from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def test_settings_recovery_code_masked_and_copy_remains_available():
    page = (ROOT / "frontend/src/pages/SettingsPage.tsx").read_text()
    assert "const [showDeviceCode, setShowDeviceCode] = useState(false)" in page
    assert 'type={showDeviceCode ? "text" : "password"}' in page
    assert 'aria-controls="deviceRecoveryCode"' in page
    assert 'aria-label={t("recoveryImportPh")}' in page
    assert 'onClick={handleCopyCode}' in page
    assert "setShowDeviceCode(false)" in page
    assert 'href="https://github.com/hett-patell/aaj"' in page
    assert 'aria-labelledby="settingsAboutTitle"' in page
    for path in (ROOT / "frontend/src/data/i18n").glob("*.ts"):
        text = path.read_text()
        for key in ("recoveryShow", "recoveryHide", "settingsSourceCode", "recoveryStorageBlocked",
                    "recoveryRetryStorage", "recoveryCodeStored", "recoveryDiscardDraft", "recoveryWaitForSave"):
            assert f'{key}: "' in text, path
