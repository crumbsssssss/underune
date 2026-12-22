; Custom steps for Underune's NSIS installer and uninstaller (included by electron-builder).
;
; 1. Uninstall confirmation page: "Are you sure you want to uninstall Underune?"
;    with a box (ticked by default) that also deletes all of Underune's files:
;    %APPDATA%\Underune (instances, installed mods, backups, downloads, logs,
;    settings, the theme icon). Games in Steam and the normal Undertale /
;    Deltarune saves are never touched.
; 2. Updates are NOT uninstalls: when a newer Underune is installed over this
;    one, the old uninstaller runs silently with --updated. Then no page is
;    shown and nothing of the user's data is deleted (${isUpdated}).
; 3. If an instance with separate saves was still "swapped in" (see
;    src/main/launch/saveSwap.ts), the user's real saves are put back first.
; 4. The unused updater copy of the installer (%LOCALAPPDATA%\underune-updater,
;    ~110 MB; Underune does not use electron-updater) is always removed.

!include "MUI2.nsh"
!include "nsDialogs.nsh"
!include "LogicLib.nsh"

!macro underuneRemoveUpdaterCache
  ${if} $installMode == "all"
    SetShellVarContext current
  ${endif}
  RMDir /r "$LOCALAPPDATA\underune-updater"
  ${if} $installMode == "all"
    SetShellVarContext all
  ${endif}
!macroend

!macro customInstall
  !insertmacro underuneRemoveUpdaterCache
!macroend

; Closing a running Underune before installing / uninstalling. electron-builder's
; own check matches processes by their folder, which Windows cannot report for a
; copy that hung while starting, so such copies blocked the setup. This finds
; them by name (only this user's) and closes them for good.
!macro customCheckAppRunning
  nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
  Pop $R0
  ${if} $R0 == 0
    ${ifNot} ${isUpdated}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "Underune is still running (it may be in the background or stuck). Click OK to close it and continue." /SD IDOK IDOK +2
      Quit
    ${endif}
    DetailPrint "Closing Underune..."
    nsExec::Exec `"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
    Pop $R0
    Sleep 1500
    nsExec::Exec `"$SYSDIR\cmd.exe" /C tasklist /FI "USERNAME eq %USERNAME%" /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /FO CSV /NH | "$SYSDIR\findstr.exe" /B /I /C:"\"${APP_EXECUTABLE_FILENAME}\""`
    Pop $R0
    ${if} $R0 == 0
      MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Some copies of Underune could not be closed. Restart your computer, then run this again." /SD IDCANCEL IDRETRY +2
      Quit
      nsExec::Exec `"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}" /FI "USERNAME eq %USERNAME%"`
      Pop $R0
      Sleep 1500
    ${endif}
  ${endif}
!macroend

!ifdef BUILD_UNINSTALLER
  Var UnderuneConfirmDialog
  Var UnderuneDeleteDataBox
  ; 1 = delete all Underune files (the default, also for silent uninstalls)
  Var UnderuneDeleteData

  !macro customUnInit
    StrCpy $UnderuneDeleteData ${BST_CHECKED}
  !macroend

  !macro customUnWelcomePage
    UninstPage custom un.underuneConfirmShow un.underuneConfirmLeave
  !macroend

  Function un.underuneConfirmShow
    !insertmacro MUI_HEADER_TEXT "Uninstall Underune" "Are you sure you want to uninstall Underune?"
    nsDialogs::Create 1018
    Pop $UnderuneConfirmDialog
    ${If} $UnderuneConfirmDialog == error
      Abort
    ${EndIf}

    ${NSD_CreateLabel} 0 0 100% 30u "Are you sure you want to uninstall Underune?$\r$\n$\r$\nUnderune and its Start-menu and desktop shortcuts will be removed from this computer."
    Pop $0

    ${NSD_CreateCheckbox} 0 40u 100% 12u "Also delete all Underune files"
    Pop $UnderuneDeleteDataBox
    ${If} $UnderuneDeleteData == ${BST_CHECKED}
      ${NSD_Check} $UnderuneDeleteDataBox
    ${EndIf}

    ${NSD_CreateLabel} 12u 54u 95% 30u "Your instances, installed mods, backups, downloads, logs and settings. Untick this to keep them for a later reinstall."
    Pop $0
    ${NSD_CreateLabel} 0 92u 100% 30u "Not affected: your games in Steam and your normal Undertale and Deltarune saves. Saves made inside Underune instances are part of the instances."
    Pop $0

    ; The button that continues is "Uninstall"; "Cancel" keeps Underune installed.
    GetDlgItem $0 $HWNDPARENT 1
    SendMessage $0 ${WM_SETTEXT} 0 "STR:&Uninstall"

    nsDialogs::Show
  FunctionEnd

  Function un.underuneConfirmLeave
    ${NSD_GetState} $UnderuneDeleteDataBox $UnderuneDeleteData
  FunctionEnd

  ; Puts the user's real saves back if an instance's saves were still swapped in
  ; (the app normally does this itself the next time it starts).
  !macro underuneRestoreHeldSaves NAME
    ${if} ${FileExists} "$LOCALAPPDATA\${NAME}.underune-held\*.*"
      ${if} $UnderuneDeleteData == ${BST_CHECKED}
        ; the instance (and its saves) is being deleted anyway
        RMDir /r "$LOCALAPPDATA\${NAME}"
      ${else}
        ; keep the instance's progress next to the kept data
        CreateDirectory "$APPDATA\Underune\recovered-saves"
        Rename "$LOCALAPPDATA\${NAME}" "$APPDATA\Underune\recovered-saves\${NAME} (instance)"
      ${endif}
      ; only succeeds when the live folder is gone, so real saves are never overwritten
      Rename "$LOCALAPPDATA\${NAME}.underune-held" "$LOCALAPPDATA\${NAME}"
      ; the swap is finished: Underune must not try to "restore" it again after a reinstall
      Delete "$APPDATA\Underune\save-vault\swap.json"
    ${endif}
  !macroend

  !macro customUnInstall
    !insertmacro underuneRemoveUpdaterCache
    ${ifNot} ${isUpdated}
      ; Electron always keeps app data per user
      ${if} $installMode == "all"
        SetShellVarContext current
      ${endif}
      !insertmacro underuneRestoreHeldSaves "UNDERTALE"
      !insertmacro underuneRestoreHeldSaves "DELTARUNE"
      ${if} $UnderuneDeleteData == ${BST_CHECKED}
        DetailPrint "Deleting Underune's files (instances, mods, backups, settings)..."
        RMDir /r "$APPDATA\Underune"
      ${endif}
      ${if} $installMode == "all"
        SetShellVarContext all
      ${endif}
    ${endif}
  !macroend
!endif
; Made by Crumbs + 21kid
