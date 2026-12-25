"""Consistency checks between dashboard.yaml, scripts.yaml, automations.yaml, configuration.yaml, go2rtc.yaml
and the README.

Run: python3 tests/check_config.py   (needs PyYAML). Exit code 1 on the first list of problems.
"""

import json
import re
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
PREFIX = "living_room_"

# Entity names of the core Reolink integration, as Home Assistant 2026.12 builds them from the
# English translations (domain -> suffix after the device prefix). A typo in a file shows up here.
REOLINK = {
    "camera": {"fluent", "clear", "snapshots_clear"},
    "switch": {"privacy_mode", "infrared_lights_in_night_mode", "guard_return", "auto_tracking",
               "siren_on_event", "push_notifications", "email_on_event"},
    "select": {"day_night_mode"},
    "sensor": {"day_night_state", "ptz_pan_position", "ptz_tilt_position"},
    "light": {"status_led"},
    "button": {"ptz_up", "ptz_down", "ptz_left", "ptz_right", "ptz_stop", "guard_set_current_position",
               "guard_go_to", "ptz_calibrate"},
    "number": {"guard_return_time", "motion_sensitivity", "ai_person_sensitivity",
               "ai_animal_sensitivity", "volume"},
    "binary_sensor": {"person", "motion", "animal", "baby_crying"},
    "siren": {"siren"},
}
# Entities that are not from the Reolink integration, on purpose.
OTHER = {"binary_sensor.front_door", "input_boolean.camera_privacy_to_restore"}
# Actions (button.press, switch.turn_on...) share the domain.name shape: skip them.
ACTIONS = {"press", "turn_on", "turn_off", "toggle", "snapshot", "record"}

ENTITY_RE = re.compile(r"\b(?:%s)\.[a-z0-9_]+\b" % "|".join(list(REOLINK) + ["input_boolean", "script"]))


class Loader(yaml.SafeLoader):
    """configuration.yaml loads the two other files with !include."""


Loader.add_constructor("!include", lambda loader, node: load(node.value))


def load(name):
    with open(ROOT / name, encoding="utf-8") as f:
        return yaml.load(f, Loader=Loader)


def walk(node):
    if isinstance(node, dict):
        yield node
        for v in node.values():
            yield from walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from walk(v)


def main():
    problems = []
    views = (load("dashboard.yaml") or {}).get("views")
    scripts = load("scripts.yaml")
    go2rtc = load("go2rtc.yaml")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")

    if not isinstance(views, list) or not all("path" in v for v in views):
        problems.append("dashboard.yaml must have a views: list, each view with a path")
        views = []
    paths = {v.get("path") for v in views}

    # every entity id used in the YAML files exists in the integration (or is listed in OTHER)
    for name in ("dashboard.yaml", "scripts.yaml", "automations.yaml"):
        text = (ROOT / name).read_text(encoding="utf-8")
        for eid in sorted(set(ENTITY_RE.findall(text))):
            domain, obj = eid.split(".", 1)
            if obj in ACTIONS:
                continue
            if domain == "script":
                if obj not in scripts:
                    problems.append(f"{name}: {eid} is not defined in scripts.yaml")
            elif eid in OTHER:
                continue
            elif not obj.startswith(PREFIX) or obj[len(PREFIX):] not in REOLINK.get(domain, ()):
                problems.append(f"{name}: {eid} is not a Reolink entity name")

    # navigation targets and the push-to-talk card
    for node in walk(views):
        nav = node.get("navigation_path")
        if nav and nav.rsplit("/", 1)[-1] not in paths:
            problems.append(f"dashboard.yaml: navigation_path {nav} points to no view")
        if node.get("type") == "custom:ptt-camera-card":
            sources = (go2rtc.get("streams") or {}).get(node.get("url"))
            if not sources:
                problems.append(f"ptt-camera-card url {node.get('url')!r} is not a go2rtc stream")
            elif not any("#backchannel=1" in s for s in (sources if isinstance(sources, list) else [sources])):
                problems.append("the ptt-camera-card stream has no #backchannel=1 source")

    # go2rtc.yaml must only hold placeholders
    streams = (go2rtc.get("streams") or {}).values()
    for s in [src for v in streams for src in (v if isinstance(v, list) else [v])]:
        if not re.match(r"^rtsp://USER:PASSWORD@CAMERA_IP:554/", s):
            problems.append(f"go2rtc.yaml: source is not a placeholder: {s[:20]}...")
    api = go2rtc.get("api") or {}
    if api.get("username") != "CHANGE_ME" or api.get("password") != "CHANGE_ME":
        problems.append("go2rtc.yaml: api credentials must stay CHANGE_ME and must not be removed")

    # configuration.yaml is the package: it brings the scripts and the automation
    package = load("configuration.yaml")
    if package.get("script") != scripts or package.get("automation") != load("automations.yaml"):
        problems.append("configuration.yaml does not load scripts.yaml and automations.yaml")

    # scripts that lift privacy mode use the shared flag, and configuration.yaml creates it
    for name in ("camera_take_snapshot", "camera_record_clip"):
        text = yaml.safe_dump(scripts.get(name, {}))
        if "input_boolean.camera_privacy_to_restore" not in text:
            problems.append(f"scripts.yaml: {name} does not use the privacy flag")
    if "camera_privacy_to_restore" not in package["input_boolean"]:
        problems.append("configuration.yaml: the input_boolean helper is missing")
    if "shell_command.camera_file_exists" not in yaml.safe_dump(scripts) or "camera_file_exists" not in package["shell_command"]:
        problems.append("the shell_command of configuration.yaml and scripts.yaml don't match")

    # one version everywhere: the card and the top of the changelog
    card = re.search(r"PTT-CAMERA-CARD %c (\S+) ", (ROOT / "ptt-camera-card.js").read_text(encoding="utf-8"))
    changelog = re.search(r"^## (\S+)", (ROOT / "CHANGELOG.md").read_text(encoding="utf-8"), re.MULTILINE)
    if not card or not changelog or card[1] != changelog[1]:
        problems.append("ptt-camera-card.js and CHANGELOG.md don't have the same version")

    # go2rtc.yaml asks for a password, so the address of step 4 must carry one
    address = re.search(r"^4\. (?:(?!^5\. ).)*?`http://(\S*)SERVER_IP:1984`", readme, re.MULTILINE | re.DOTALL)
    if not address or not re.fullmatch(r"\w+:\w+@", address[1]):
        problems.append("README.md: the go2rtc address given to WebRTC Camera has no username and password")

    # one minimum version of Home Assistant
    minimum = json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))["homeassistant"]
    if f"Home Assistant {minimum.rsplit('.', 1)[0]} or newer" not in readme:
        problems.append(f"README.md and hacs.json ({minimum}) don't ask for the same Home Assistant version")

    # files listed in the pages exist
    for page in [ROOT / "README.md", *(ROOT / "docs").glob("*.md")]:
        for link in re.findall(r"\]\(([^)#:]+)(?:#[^)]*)?\)", page.read_text(encoding="utf-8")):
            if not (page.parent / link).exists():
                problems.append(f"{page.name} links to a missing file: {link}")

    # docs/entities.md lists the entities of the files, no more, no less
    used = {eid for name in ("dashboard.yaml", "scripts.yaml", "automations.yaml")
            for eid in ENTITY_RE.findall((ROOT / name).read_text(encoding="utf-8")) if f".{PREFIX}" in eid}
    rows = re.findall(r"^\| `(\w+)\.` \| (.+) \|$", (ROOT / "docs" / "entities.md").read_text(encoding="utf-8"), re.MULTILINE)
    listed = {f"{domain}.{name}" for domain, names in rows for name in re.findall(r"`(\w+)`", names)}
    if used != listed:
        problems.append(f"docs/entities.md and the files differ: {sorted(used ^ listed)}")

    if problems:
        print("\n".join(problems))
        return 1
    print(f"ok: {len(views)} views, {len(scripts)} scripts, {len(go2rtc.get('streams') or {})} go2rtc stream")
    return 0


if __name__ == "__main__":
    sys.exit(main())
