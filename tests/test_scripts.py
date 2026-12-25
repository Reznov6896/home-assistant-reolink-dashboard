"""Runs the snapshot and clip scripts, and the automation behind them, in a Home Assistant test instance.
The camera is a fake one; the shell command that looks for the file is the real one."""

import asyncio
import json
import re
import shutil
from datetime import timedelta
from pathlib import Path

import homeassistant
import pytest
import yaml
from homeassistant.core import CoreState, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.check_config import async_check_ha_config_file
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify
from pytest_homeassistant.common import async_fire_time_changed, async_mock_service

ROOT = Path(__file__).parent.parent
TEXT = re.sub(r"\b(seconds|minutes|wake_up): \d+",  # no real waiting
              lambda m: f"{m[1].replace('minutes', 'seconds')}: 0.05",
              (ROOT / "scripts.yaml").read_text(encoding="utf-8"))
AUTOMATIONS = yaml.safe_load((ROOT / "automations.yaml").read_text(encoding="utf-8"))
SHELL = yaml.safe_load(  # without the two !include lines
    (ROOT / "configuration.yaml").read_text(encoding="utf-8").replace("!include ", ""))["shell_command"]
PRIVACY = "switch.living_room_privacy_mode"
FLAG = "input_boolean.camera_privacy_to_restore"
CASES = pytest.mark.parametrize(("script", "service", "camera", "word"), [
    ("camera_take_snapshot", "snapshot", "camera.living_room_snapshots_clear", "Snapshot"),
    ("camera_record_clip", "record", "camera.living_room_clear", "Clip"),
])


def test_entity_names_come_from_the_integration():
    """Every name of docs/entities.md is the English name of an entity of Home Assistant's Reolink integration."""
    def names(path):
        entities = json.loads(path.read_text(encoding="utf-8"))["entity"]
        return {domain: {slugify(e.get("name", "")) for e in group.values()} for domain, group in entities.items()}
    english = names(Path(homeassistant.__file__).parent / "components" / "reolink" / "translations" / "en.json")
    rows = re.findall(r"^\| `(\w+)\.` \| (.+) \|$", (ROOT / "docs" / "entities.md").read_text(encoding="utf-8"), re.MULTILINE)
    assert len(rows) == 9
    unknown = {f"{d}.{n}" for d, found in rows for n in re.findall(r"`living_room_(\w+)`", found) if n not in english[d]}
    assert unknown == {"binary_sensor.motion"}  # named by its device class


@pytest.fixture(autouse=True)
def config_folder(hass, tmp_path):
    hass.config.config_dir = str(tmp_path)


@pytest.fixture
def run(hass, tmp_path):
    async def _run(script, service, camera, action, privacy_at_the_end="off", privacy="on", camera_state="idle",
                   meanwhile=None):
        """Starts in privacy mode unless told otherwise; returns the messages and the privacy restores."""
        hass.states.async_set(PRIVACY, privacy)
        hass.states.async_set(FLAG, "off")
        hass.states.async_set(camera, camera_state)

        async def capture(call):
            await action(tmp_path / Path(call.data["filename"]).name)

        hass.services.async_register("camera", service, capture)
        for value in ("on", "off"):
            hass.services.async_register("input_boolean", f"turn_{value}", callback(
                lambda call, value=value: hass.states.async_set(FLAG, value)))
        hass.services.async_register("switch", "turn_off", callback(
            lambda call: hass.states.async_set(PRIVACY, privacy_at_the_end)))
        restored = async_mock_service(hass, "switch", "turn_on")
        notes = async_mock_service(hass, "persistent_notification", "create")
        assert await async_setup_component(hass, "shell_command", {"shell_command": SHELL})
        scripts = yaml.safe_load(TEXT.replace("/media/reolink", str(tmp_path)))
        assert await async_setup_component(hass, "script", {"script": scripts})
        if meanwhile:
            hass.async_create_task(meanwhile())
        async with asyncio.timeout(10):
            await hass.services.async_call("script", script, blocking=True)
        return [n.data["message"] for n in notes], restored

    return _run


async def _writes(path):
    path.write_bytes(b"image")


async def _writes_an_empty_file(path):
    path.touch()


async def _no_image(path):
    """Camera unavailable, or answering without an image: Home Assistant writes nothing and reports nothing."""


async def _fails(path):
    raise HomeAssistantError("no answer")


@CASES
async def test_saved(hass, tmp_path, run, script, service, camera, word):
    notes, restored = await run(script, service, camera, _writes)
    [file] = [f for f in tmp_path.iterdir() if f.stem.startswith(("photo", "video"))]
    assert notes == [f"{word} saved: {file}"]
    assert [c.data["entity_id"] for c in restored] == [[PRIVACY]]
    assert hass.states.get(FLAG).state == "off"


@CASES
@pytest.mark.parametrize("action", [_no_image, _writes_an_empty_file, _fails])
async def test_nothing_saved(run, script, service, camera, word, action):
    notes, restored = await run(script, service, camera, action)
    assert notes == [f"{word} failed, no file saved"]
    assert [c.data["entity_id"] for c in restored] == [[PRIVACY]]


async def test_clip_of_a_stream_that_never_answers(run):
    """camera.record never returns then: the clip script gives up, says so and restores privacy mode."""
    async def stuck(path):
        await asyncio.Event().wait()

    notes, restored = await run("camera_record_clip", "record", "camera.living_room_clear", stuck)
    assert notes == ["Clip failed, no file saved"]
    assert [c.data["entity_id"] for c in restored] == [[PRIVACY]]


@CASES
async def test_camera_unreachable_at_the_end(hass, run, script, service, camera, word):
    """Privacy mode can't be restored now: the flag stays on for the automation."""
    notes, restored = await run(script, service, camera, _writes, privacy_at_the_end="unavailable")
    assert restored == []
    assert hass.states.get(FLAG).state == "on"
    # another capture right after, the camera still away: the flag must survive it too
    await hass.services.async_call("script", script, blocking=True)
    assert hass.states.get(FLAG).state == "on"
    hass.states.async_set(PRIVACY, "off")
    await hass.services.async_call("script", script, blocking=True)
    assert restored[0].data["entity_id"] == [PRIVACY]


async def _stop_automation(hass):
    """Its timer runs every minute: without this, the test instance reports it as left behind."""
    await hass.services.async_call("automation", "turn_off", {"entity_id": "all"}, blocking=True)


@pytest.fixture
async def interrupted(hass):
    """The automation, with the flag left on by an interrupted capture. Returns the privacy restores."""
    hass.set_state(CoreState.not_running)
    hass.states.async_set(FLAG, "on")
    for script in ("camera_take_snapshot", "camera_record_clip"):
        hass.states.async_set(f"script.{script}", "off")
    hass.services.async_register("input_boolean", "turn_off", callback(
        lambda call: hass.states.async_set(FLAG, "off")))
    restored = async_mock_service(hass, "switch", "turn_on")
    assert await async_setup_component(hass, "automation", {"automation": AUTOMATIONS})
    yield restored
    await _stop_automation(hass)


async def test_restart_during_a_clip_restores_privacy(hass, interrupted):
    hass.states.async_set(PRIVACY, "off")
    await hass.async_start()
    await hass.async_block_till_done()
    assert [c.data["entity_id"] for c in interrupted] == [[PRIVACY]]
    assert hass.states.get(FLAG).state == "off"


async def test_restart_with_the_camera_back_later(hass, interrupted):
    hass.states.async_set(PRIVACY, "unavailable")
    await hass.async_start()
    await hass.async_block_till_done()
    assert interrupted == []
    assert hass.states.get(FLAG).state == "on"
    hass.states.async_set(PRIVACY, "off")
    await hass.async_block_till_done()
    assert len(interrupted) == 1
    assert hass.states.get(FLAG).state == "off"


async def test_stopped_script_restores_privacy(hass, interrupted):
    hass.states.async_set(PRIVACY, "off")
    hass.states.async_set("script.camera_record_clip", "on")
    await hass.async_start()
    await hass.async_block_till_done()
    assert interrupted == []  # a capture is running: it needs the camera
    hass.states.async_set("script.camera_record_clip", "off")
    await hass.async_block_till_done()
    assert len(interrupted) == 1


async def test_nothing_to_restore(hass, interrupted):
    hass.states.async_set(FLAG, "off")
    hass.states.async_set(PRIVACY, "off")
    await hass.async_start()
    await hass.async_block_till_done()
    hass.states.async_set(PRIVACY, "on")
    hass.states.async_set(PRIVACY, "off")
    await hass.async_block_till_done()
    assert interrupted == []


@pytest.fixture
async def together(hass, tmp_path):
    """The real scripts, automation and helper, with a camera that takes a moment to answer
    and refuses privacy mode as many times as asked."""
    refusals = []

    async def capture(call):
        await _writes(tmp_path / Path(call.data["filename"]).name)

    async def privacy_off(call):
        await asyncio.sleep(0.01)
        hass.states.async_set(PRIVACY, "off")

    async def privacy_on(call):
        await asyncio.sleep(0.01)
        if refusals:
            refusals.pop()
            raise HomeAssistantError("no answer")
        hass.states.async_set(PRIVACY, "on")

    hass.states.async_set(PRIVACY, "on")
    for camera, service in (("clear", "record"), ("snapshots_clear", "snapshot")):
        hass.states.async_set(f"camera.living_room_{camera}", "idle")
        hass.services.async_register("camera", service, capture)
    hass.services.async_register("switch", "turn_on", privacy_on)
    hass.services.async_register("switch", "turn_off", privacy_off)
    async_mock_service(hass, "persistent_notification", "create")
    scripts = yaml.safe_load(TEXT.replace("/media/reolink", str(tmp_path)))
    for domain, config in (("shell_command", SHELL), ("input_boolean", {"camera_privacy_to_restore": None}),
                           ("script", scripts), ("automation", AUTOMATIONS)):
        assert await async_setup_component(hass, domain, {domain: config})
    yield refusals
    await _stop_automation(hass)


@CASES
async def test_camera_refuses_privacy_mode_twice(hass, together, script, service, camera, word):
    """The script, then the automation: nothing changes state after that, only the clock can ask again."""
    together += [1, 1]
    with pytest.raises(HomeAssistantError):
        await hass.services.async_call("script", script, blocking=True)
    await hass.async_block_till_done()
    assert (together, hass.states.get(PRIVACY).state, hass.states.get(FLAG).state) == ([], "off", "on")
    async_fire_time_changed(hass, dt_util.utcnow().replace(second=0) + timedelta(minutes=1, seconds=1))
    await hass.async_block_till_done()
    assert (hass.states.get(PRIVACY).state, hass.states.get(FLAG).state) == ("on", "off")


@pytest.mark.parametrize(("first", "second"), [("record_clip", "take_snapshot"), ("take_snapshot", "record_clip")])
async def test_capture_asked_while_the_other_one_ends(hass, together, first, second):
    """Between "privacy mode on" and "helper off" of the first script, the second one lifts privacy mode again."""
    started = []

    @callback
    def privacy_is_back(event):
        if event.data["entity_id"] == PRIVACY and event.data["new_state"].state == "on" and not started:
            started.append(hass.async_create_task(hass.services.async_call("script", f"camera_{second}", blocking=True)))

    hass.bus.async_listen("state_changed", privacy_is_back)
    await hass.services.async_call("script", f"camera_{first}", blocking=True)
    await started[0]
    await hass.async_block_till_done()
    assert (hass.states.get(PRIVACY).state, hass.states.get(FLAG).state) == ("on", "off")


@CASES
async def test_capture_waits_for_a_camera_that_just_came_back(hass, tmp_path, run, script, service, camera, word):
    """Privacy mode was lifted by hand, or by the other script: this one has nothing to lift, the camera still wakes up."""
    seen = []

    async def capture(path):
        state = hass.states.get(camera)
        seen.append((state.state, dt_util.utcnow() - state.last_changed >= timedelta(seconds=0.05)))  # wake_up
        await _writes(path)

    async def wake_up():
        await asyncio.sleep(0.02)
        hass.states.async_set(camera, "idle")

    notes, _ = await run(script, service, camera, capture, privacy="off", camera_state="unavailable", meanwhile=wake_up)
    assert seen == [("idle", True)]
    assert notes[0].startswith(f"{word} saved")


@pytest.mark.parametrize("direction", ["up", "down", "left", "right"])
async def test_stop_is_sent_even_if_the_move_reports_an_error(hass, direction):
    """The camera can move with only its answer lost: without Stop it goes on to the end stop."""
    pressed = []

    @callback
    def press(call):
        pressed.append(call.data["entity_id"][0])
        if len(pressed) == 1:
            raise HomeAssistantError("timeout")

    hass.services.async_register("button", "press", press)
    scripts = yaml.safe_load(TEXT)
    assert await async_setup_component(hass, "script", {"script": scripts})
    await hass.services.async_call("script", f"camera_ptz_{direction}", blocking=True)
    assert pressed == [f"button.living_room_ptz_{direction}", "button.living_room_ptz_stop"]


@pytest.mark.parametrize("packages", ["\n    reolink_dashboard: !include reolink/configuration.yaml", " !include_dir_named packages"])
async def test_the_package_loads_as_the_readme_says(hass, tmp_path, packages):
    """The two ways of the README, through Home Assistant's own check."""
    (tmp_path / "packages").mkdir()
    (tmp_path / "packages" / "reolink_dashboard.yaml").write_text("!include ../reolink/configuration.yaml\n", encoding="utf-8")
    (tmp_path / "reolink").mkdir()
    for name in ("configuration.yaml", "scripts.yaml", "automations.yaml"):
        shutil.copy(ROOT / name, tmp_path / "reolink" / name)
    (tmp_path / "configuration.yaml").write_text(
        f"homeassistant:\n  packages:{packages}\n", encoding="utf-8")
    res = await async_check_ha_config_file(hass)
    assert not res.errors, [str(e) for e in res.errors]
    assert not res.warnings, [str(w) for w in res.warnings]
    assert len(res["script"]) == 7 and all(s.validation_status == "ok" for s in res["script"].values())
    assert [a.validation_status for a in res["automation"]] == ["ok"]
    assert "camera_file_exists" in res["shell_command"] and "camera_privacy_to_restore" in res["input_boolean"]
