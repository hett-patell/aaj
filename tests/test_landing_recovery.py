"""The landing demonstration uses only public, verifiable sample quotes."""
from pathlib import Path
import subprocess

import pytest

ROOT = Path(__file__).resolve().parents[1]


def test_landing_sample_queries_and_letter_sources(tmp_path):
    esbuild = ROOT / "frontend/node_modules/.bin/esbuild"
    if not esbuild.exists():
        pytest.skip("Install frontend dependencies to exercise the actual sample logic")
    output = tmp_path / "samples.cjs"
    subprocess.run([str(esbuild), "frontend/src/data/landingSamples.ts", "--bundle", "--platform=node", "--format=cjs", f"--outfile={output}"], cwd=ROOT, check=True, capture_output=True)
    script = """
    const assert = require("node:assert/strict");
    const { SAMPLE_DAYS, findSampleEvidence, sampleLetter } = require(process.argv[1]);
    assert.equal(findSampleEvidence("When did I see Rohan?")[0].evidence.name, "Rohan");
    assert.equal(findSampleEvidence("Did I go to Paris?").length, 0);
    assert.equal(findSampleEvidence("पापा")[0].day.key, "hi");
    assert.equal(findSampleEvidence("ઘર")[0].day.key, "gu");
    for (const day of SAMPLE_DAYS)
        for (const e of day.evidence) assert.ok(day.transcript.includes(e.quote));
    for (const lang of ["en", "gu", "hi"]) {
        const letter = sampleLetter(["gu","mix"], lang);
        assert.equal(letter.days.length, 2);
        for (const d of letter.days) assert.ok(letter.text.includes(d.evidence[0].quote));
        assert.ok(!letter.text.includes(SAMPLE_DAYS[1].evidence[0].quote));
    }
    """
    subprocess.run(["node", "-e", script, str(output)], check=True, cwd=ROOT, capture_output=True)


def test_public_landing_has_real_ctas_and_does_not_use_diary_or_api():
    page = (ROOT / "frontend/src/pages/LandingPage.tsx").read_text()
    data = (ROOT / "frontend/src/data/landingSamples.ts").read_text()
    assert "context/AajContext" not in page and "api/client" not in page
    assert "fetch(" not in page + data and "localStorage" not in page + data
    assert 'id="sample-ask"' in page and 'id="sample-letter"' in page
    assert "findSampleEvidence(searched)" in page and "sampleLetter(days,lang)" in page
    assert "server under a random browser device ID" in page
    assert "No matching memory" in page
