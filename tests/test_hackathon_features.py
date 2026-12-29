"""Recovery: exercise actual API sample wire shape, local recap/lens and privacy-safe canvas."""
import json
import subprocess
from pathlib import Path
import pytest
from server.app import diary_today
ROOT=Path(__file__).resolve().parent.parent
def test_recap_lens_postcard_real_samples(client,device_a,tmp_path):
    esbuild=ROOT/"frontend/node_modules/.bin/esbuild"
    if not esbuild.exists(): pytest.skip("Run npm ci in frontend")
    api=client.get("/api/entries",headers=device_a)
    assert api.status_code==200
    payload={"entries":api.json()["entries"],"today":diary_today().isoformat()}
    out=tmp_path/"features.mjs"
    bundle=subprocess.run([str(esbuild),"tests/hackathon_features.mjs","--bundle","--platform=node","--format=esm",f"--outfile={out}"],cwd=ROOT,capture_output=True,text=True,timeout=30)
    assert bundle.returncode==0,bundle.stderr
    test=subprocess.run(["node",str(out)],input=json.dumps(payload),cwd=ROOT,capture_output=True,text=True,timeout=30)
    assert test.returncode==0,test.stderr
def test_immediate_counts_and_explicit_preview_export():
    insight=(ROOT/"frontend/src/pages/InsightsPage.tsx").read_text()
    assert "<Counter" not in insight and "formatMetric(metrics.entryCount)" in insight
    assert 't("sampleBadge")' in insight
    card=(ROOT/"frontend/src/components/RecapPostcard.tsx").read_text()
    assert "canvasToBlob(canvasRef.current)" in card and "disabled={!ready||saving}" in card
    recap=(ROOT/"frontend/src/components/YearRecap.tsx").read_text()
    assert "<RecapPostcard recap={recap}" in recap and "onClick={downloadPreview}" in recap
