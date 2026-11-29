; Custom steps for Underune's NSIS installer (included by electron-builder).
;
; Underune does not use electron-updater, so the copy of the installer that
; electron-builder keeps in %LOCALAPPDATA%\underune-updater for differential
; updates is never used. It is removed after installing and when uninstalling,
; so it does not waste ~110 MB or stay behind after Underune is removed.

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

!macro customUnInstall
  !insertmacro underuneRemoveUpdaterCache
!macroend
; Made by Crumbs + 21kid
