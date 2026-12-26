; Vivex Windows installer (NSIS).
; Plain wizard: welcome, folder, install, finish page with "Run Vivex" and
; "Create a desktop shortcut". No version number anywhere, only the app name.
Unicode true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

Name "Vivex"
BrandingText "Vivex"
OutFile "Vivex Setup.exe"
; Per-user install: no administrator prompt, no UAC dialog.
RequestExecutionLevel user
InstallDir "$LOCALAPPDATA\Programs\Vivex"
InstallDirRegKey HKCU "Software\Vivex" "InstallDir"
ShowInstDetails nevershow

!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Welcome to Vivex Setup"
!define MUI_WELCOMEPAGE_TEXT "Setup will guide you through the installation of Vivex.$\r$\n$\r$\nIt is recommended that you close all other applications before starting Setup. This will make it possible to update relevant system files without having to reboot your computer.$\r$\n$\r$\nClick Next to continue."
!define MUI_DIRECTORYPAGE_TEXT_TOP "Setup will install Vivex in the following folder. To install in a different folder, click Browse and select another folder. Click Next to continue."

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
Page custom FinishPageCreate FinishPageLeave
!insertmacro MUI_LANGUAGE "English"

Icon "..\src-tauri\icons\icon.ico"
UninstallIcon "..\src-tauri\icons\icon.ico"

Var RunCheck
Var DesktopCheck
Var RunState
Var DesktopState

Section "Vivex" MainSection
  SetOutPath "$INSTDIR"
  File "..\Vivex.exe"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\Vivex"
  CreateShortcut "$SMPROGRAMS\Vivex\Vivex.lnk" "$INSTDIR\Vivex.exe" "" "$INSTDIR\Vivex.exe" 0
  CreateShortcut "$SMPROGRAMS\Vivex\Uninstall Vivex.lnk" "$INSTDIR\Uninstall.exe"

  WriteRegStr HKCU "Software\Vivex" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "DisplayName" "Vivex"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "DisplayIcon" "$INSTDIR\Vivex.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "Publisher" "Vivex"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "InstallLocation" "$INSTDIR"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex" "NoRepair" 1
SectionEnd

Function FinishPageCreate
  !insertmacro MUI_HEADER_TEXT "Completing Vivex Setup" "Vivex has been installed on your computer."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ${NSD_CreateLabel} 0 0 100% 26u "Vivex has been installed on your computer.$\r$\nClick Finish to close Setup."
  Pop $0

  ${NSD_CreateCheckbox} 0 34u 100% 12u "Run Vivex"
  Pop $RunCheck
  ${NSD_SetState} $RunCheck ${BST_CHECKED}

  ${NSD_CreateCheckbox} 0 50u 100% 12u "Create a desktop shortcut"
  Pop $DesktopCheck
  ${NSD_SetState} $DesktopCheck ${BST_CHECKED}

  nsDialogs::Show
FunctionEnd

Function FinishPageLeave
  ${NSD_GetState} $RunCheck $RunState
  ${NSD_GetState} $DesktopCheck $DesktopState

  ${If} $DesktopState == ${BST_CHECKED}
    CreateShortcut "$DESKTOP\Vivex.lnk" "$INSTDIR\Vivex.exe" "" "$INSTDIR\Vivex.exe" 0
  ${EndIf}
  ${If} $RunState == ${BST_CHECKED}
    Exec '"$INSTDIR\Vivex.exe"'
  ${EndIf}
FunctionEnd

Section "Uninstall"
  Delete "$INSTDIR\Vivex.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Vivex.lnk"
  Delete "$SMPROGRAMS\Vivex\Vivex.lnk"
  Delete "$SMPROGRAMS\Vivex\Uninstall Vivex.lnk"
  RMDir "$SMPROGRAMS\Vivex"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Vivex"
  DeleteRegKey HKCU "Software\Vivex"
SectionEnd
