; Builds Driver-View-Setup.exe with Inno Setup (free).
; Run:  ISCC.exe /DAppVersion=1.0.0 installer\driver_view.iss

#define AppName "Driver View"
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{3581C038-1909-424C-B7DF-39EDE8420111}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher=Osprey Racing
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\{#AppName}
DefaultGroupName=Osprey Racing
DisableProgramGroupPage=yes
OutputDir=..\dist
OutputBaseFilename=Driver-View-Setup
SetupIconFile=..\driver_view\web\favicon.ico
UninstallDisplayIcon={app}\driver_view\web\favicon.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
CloseApplications=yes
RestartApplications=no

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[InstallDelete]
Type: filesandordirs; Name: "{app}\driver_view"

[Files]
Source: "..\python\*"; DestDir: "{app}\python"; Excludes: "__pycache__,*.sldprt,*.sldasm,*.step,*.stp,*.stl,*.iges,*.igs,*.obj,*.x_t,car.json,car.step"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "..\driver_view\*"; DestDir: "{app}\driver_view"; Excludes: "__pycache__,*.sldprt,*.sldasm,*.step,*.stp,*.stl,*.iges,*.igs,*.obj,*.x_t,car.json,car.step"; Flags: recursesubdirs createallsubdirs ignoreversion
Source: "..\run_driver_view.py"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\README.md"; DestDir: "{app}"; Flags: ignoreversion

[UninstallDelete]
; Removing the game also removes everything it saved or downloaded.
Type: filesandordirs; Name: "{app}"
Type: filesandordirs; Name: "{localappdata}\DriverView"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\run_driver_view.py"""; WorkingDir: "{app}"; IconFilename: "{app}\driver_view\web\favicon.ico"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\run_driver_view.py"""; WorkingDir: "{app}"; IconFilename: "{app}\driver_view\web\favicon.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\run_driver_view.py"""; WorkingDir: "{app}"; Description: "Open {#AppName}"; Flags: nowait postinstall skipifsilent
Filename: "{app}\python\pythonw.exe"; Parameters: """{app}\run_driver_view.py"""; WorkingDir: "{app}"; Flags: nowait; Check: ShouldRelaunch

[Code]
function ShouldRelaunch: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:NOLAUNCH|0}') <> '1');
end;
