"""Build the unsigned MSIX for the Microsoft Store (the Store signs it).

Usage: python scripts/make_msix.py
The package lands in <cargo target>/msix/.
"""
import json
import os
import shutil
import subprocess
from pathlib import Path

# From Partner Center > Product management > Product identity.
NAME = "MehmoodUlHaq.AroLume"
PUBLISHER = "CN=4A2AF552-A222-4827-B281-218A6CA691E8"
PUBLISHER_NAME = "Mehmood Ul Haq"
FAMILY = "MehmoodUlHaq.AroLume_ff19yex5nwyhw"

ROOT = Path(__file__).resolve().parent.parent
LOGOS = ["StoreLogo.png", "Square44x44Logo.png", "Square150x150Logo.png"]

MANIFEST = """<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
  xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
  xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
  IgnorableNamespaces="uap rescap">
  <Identity Name="{name}" Publisher="{publisher}" Version="{version}" ProcessorArchitecture="x64" />
  <Properties>
    <DisplayName>AroLume</DisplayName>
    <PublisherDisplayName>{publisher_name}</PublisherDisplayName>
    <Logo>icons\\StoreLogo.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.26100.0" />
  </Dependencies>
  <Resources>
    <Resource Language="en-us" />
  </Resources>
  <Applications>
    <Application Id="App" Executable="arolume.exe" EntryPoint="Windows.FullTrustApplication">
      <uap:VisualElements DisplayName="AroLume" Description="A light desktop app for Claude Code"
        BackgroundColor="transparent" Square150x150Logo="icons\\Square150x150Logo.png"
        Square44x44Logo="icons\\Square44x44Logo.png" />
    </Application>
  </Applications>
  <Capabilities>
    <rescap:Capability Name="runFullTrust" />
  </Capabilities>
</Package>
"""


def store_version(version):
    """The Store rejects a leading 0 and keeps the fourth part for itself, so 0.6.0 -> 1.6.0.0."""
    major, minor, patch = (int(p) for p in version.split("."))
    return f"{major + 1}.{minor}.{patch}.0"


def main():
    assert store_version("0.6.0") == "1.6.0.0" and store_version("1.0.2") == "2.0.2.0"
    version = json.loads((ROOT / "src-tauri/tauri.conf.json").read_text(encoding="utf-8"))["version"]
    meta = subprocess.check_output(
        ["cargo", "metadata", "--format-version=1", "--no-deps"], cwd=ROOT / "src-tauri"
    )
    target = Path(os.environ.get("CARGO_TARGET_DIR") or json.loads(meta)["target_directory"])

    env = os.environ | {"VITE_STORE": "1", "AROLUME_APP_ID": f"{FAMILY}!App"}
    npm = shutil.which("npm")
    subprocess.run([npm, "run", "tauri", "build", "--", "--no-bundle"], cwd=ROOT, env=env, check=True)

    out = target / "msix"
    stage = out / "stage"
    shutil.rmtree(stage, ignore_errors=True)
    (stage / "icons").mkdir(parents=True)
    shutil.copy(target / "release/arolume.exe", stage)
    for logo in LOGOS:
        shutil.copy(ROOT / "src-tauri/icons" / logo, stage / "icons")
    manifest = MANIFEST.format(
        name=NAME, publisher=PUBLISHER, publisher_name=PUBLISHER_NAME, version=store_version(version)
    )
    (stage / "AppxManifest.xml").write_text(manifest, encoding="utf-8")

    kits = Path(os.environ["ProgramFiles(x86)"]) / "Windows Kits/10/bin"
    makeappx = sorted(kits.glob("*/x64/makeappx.exe"))[-1]
    package = out / f"AroLume_{store_version(version)}_x64.msix"
    subprocess.run([makeappx, "pack", "/o", "/d", stage, "/p", package], check=True)
    print(package)


if __name__ == "__main__":
    main()
