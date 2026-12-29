"""Tests for the capture-first diary, local sample tour, and safe clearing."""
from pathlib import Path
import shutil
import subprocess
import pytest
ROOT = Path(__file__).resolve().parent.parent

def test_today_memory_data_and_sample_journey(tmp_path):
    node = shutil.which("node")
    esbuild = ROOT / "frontend" / "node_modules" / ".bin" / "esbuild"
    if not node or not esbuild.exists():
        pytest.skip("Frontend dependencies not installed; run npm ci in frontend")
    bundled = tmp_path / "today-ui-unit.cjs"
    subprocess.run([str(esbuild),str(ROOT/"tests"/"today_ui_unit.ts"),"--bundle","--platform=node",f"--outfile={bundled}"],check=True,cwd=ROOT,capture_output=True)
    subprocess.run([node,str(bundled)],check=True,cwd=ROOT,capture_output=True)

def test_sample_journey_has_no_capture_or_ai_api_dependencies():
    source = (ROOT/"frontend"/"src"/"components"/"TodayMemory.tsx").read_text(encoding="utf-8")
    sample = source.split("export const SampleJourney",1)[1]
    assert "aajApi" not in sample and "fetch(" not in sample
    assert "ensurePrivacy" not in sample and "triggerGlobalMic" not in sample
    assert "sampleTourEntries(entries)" in sample

def test_top_sample_clear_only_hides_examples(client,device_a,device_b):
    generation=client.get("/api/entries",headers=device_a).json()["generation"]
    text="An ordinary personal journal entry for this test."
    created=client.post("/api/entries/text",headers=device_a,json={"transcript":text,"language":"en-IN","delete_generation":generation})
    assert created.status_code==200,created.text
    own_id=created.json()["entry"]["id"]
    before=client.get("/api/entries",headers=device_a).json()["entries"]
    assert any(e["is_sample"] for e in before)
    assert any(e["id"]==own_id for e in before)
    assert client.post("/api/sample/clear",headers=device_a).status_code==200
    after=client.get("/api/entries",headers=device_a).json()["entries"]
    assert [e["id"] for e in after]==[own_id]
    assert after[0]["transcript"]==text
    assert all(e["is_sample"] for e in client.get("/api/entries",headers=device_b).json()["entries"])

def test_sample_clear_is_visible_in_shell_and_has_confirmation():
    src=ROOT/"frontend"/"src"
    shell=(src/"components"/"AppShell.tsx").read_text(encoding="utf-8")
    today=(src/"pages"/"TodayPage.tsx").read_text(encoding="utf-8")
    assert shell.index('id="clearSampleEntriesBtn"')<shell.index('<main id="main"')
    assert 'hasSamples && route !== "settings"' in shell
    assert 'clearSamples(' not in today
    assert 'aria-expanded={confirmClearSamples}' in shell
    assert 'if (!confirmClearSamples || clearingSamples || diaryTransitionBusy) return;' in shell
    assert 'disabled={clearingSamples || diaryTransitionBusy || !identityPersisted}' in shell
    assert 'hidden={!confirmClearSamples}' in shell
