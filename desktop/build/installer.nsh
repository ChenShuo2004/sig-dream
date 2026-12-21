# Keep OpenTV.exe for the existing installer and signing contracts. Separate
# the candidate's default destination before the multi-user macros expand.
!if "${APP_ID}" == "io.opentv.desktop.candidate"
  !define /redef APP_FILENAME "OpenDesignTV-Candidate"
  !define DEEP_LINK_PROTOCOL_KEY "Software\Classes\opendesign-tv-candidate"
  !define UPDATE_PROTOCOL_KEY "Software\Classes\opentv-update-candidate"
!else
  !define DEEP_LINK_PROTOCOL_KEY "Software\Classes\opendesign-tv"
  !define UPDATE_PROTOCOL_KEY "Software\Classes\opentv-update"
!endif

# electron-builder generates NSIS file associations but no URL handler.
# Quote both arguments, including installations under a path containing spaces.
# electron-builder 26 uses the association name as ProgID. Verify this override
# before moving to v27, which generates hashed ProgIDs.
!macro quoteProjectHandler ext
  WriteRegStr SHELL_CONTEXT "Software\Classes\OpenDesignTV.${ext}\shell\open\command" "" '"$appExe" -- "%1"'
!macroend

# A different executable or even an extra argument means the command isn't ours.
!macro removeOwnedProtocol hive key directory
  Push $0
  ReadRegStr $0 ${hive} "${key}\shell\open\command" ""
  ${If} $0 == '"${directory}\${APP_EXECUTABLE_FILENAME}" -- "%1"'
    DeleteRegKey ${hive} "${key}"
  ${EndIf}
  Pop $0
  ClearErrors
!macroend

!macro customInstall
  !if "${APP_ID}" == "io.opentv.desktop"
    !insertmacro quoteProjectHandler "odtv"
    !insertmacro quoteProjectHandler "opendesign-tv.zip"
    !insertmacro quoteProjectHandler "opentv.zip"
  !endif

  # The previous uninstaller keeps both commands on --updated. Only now,
  # after installApplicationFiles, can we remove owned HKCU shadows.
  ${If} $installMode == "all"
  ${AndIf} $previousUserInstall != ""
    !insertmacro removeOwnedProtocol HKCU "${DEEP_LINK_PROTOCOL_KEY}" "$previousUserInstall"
    !insertmacro removeOwnedProtocol HKCU "${UPDATE_PROTOCOL_KEY}" "$previousUserInstall"
  ${EndIf}

  WriteRegStr SHELL_CONTEXT "${DEEP_LINK_PROTOCOL_KEY}" "" "URL:OpenDesign TV"
  WriteRegStr SHELL_CONTEXT "${DEEP_LINK_PROTOCOL_KEY}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "${DEEP_LINK_PROTOCOL_KEY}\shell\open\command" "" '"$appExe" -- "%1"'

  # Notification Center can launch the installed app after the banner expires.
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}" "" "URL:OpenDesign TV Update"
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}" "URL Protocol" ""
  WriteRegStr SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}\shell\open\command" "" '"$appExe" -- "%1"'
  System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
!macroend

# The assisted installer appends APP_FILENAME to a selected directory.
# An earlier silent /D install can have any name. Keep its recorded path
# when the user accepts it, and use the normal guard for new destinations.
!macro customPageAfterChangeDir
  !define /redef MUI_PAGE_CUSTOMFUNCTION_PRE preserveInstallLocation
  Function preserveInstallLocation
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $0 == ""
    ${OrIf} $0 != $INSTDIR
      Call instFilesPre
    ${EndIf}
  FunctionEnd
!macroend

# The pinned builder's stock makensis has no LogSet support. Emit bounded
# stage records only in the E2E process's private TEMP. Never log arguments.
!include LogicLib.nsh
!macro openTvStage stage
  Push $0
  Push $1
  ReadEnvStr $0 "OPENTV_NSIS_DIAGNOSTICS"
  ${If} $0 == "1"
    GetTempFileName $0 "$TEMP"
    FileOpen $1 "$0" w
    FileWrite $1 "${stage}"
    FileClose $1
    Rename "$0" "$0.opentv-stage"
  ${EndIf}
  Pop $1
  Pop $0
  ClearErrors
!macroend

!macro customInit
  # Capture the per-user owner before an all-users install uninstalls it.
  Var /GLOBAL previousUserInstall
  ReadRegStr $previousUserInstall HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ClearErrors
  !insertmacro openTvStage "install-init"
!macroend
!macro customUnInit
  !insertmacro openTvStage "uninstall-init"
!macroend
!ifdef BUILD_UNINSTALLER
  Function un.onUninstSuccess
    !insertmacro openTvStage "uninstalled"
  FunctionEnd
!else
  Function .onInstSuccess
    !insertmacro openTvStage "installed"
  FunctionEnd
!endif

# electron-builder invokes the old uninstaller during upgrades too.
!macro customUnInstall
  # This hook runs before un.atomicRMDir. On a locked file, un.restoreFiles
  # rolls back only the files and aborts. Leave protocol changes to customInstall.
  ${IfNot} ${isUpdated}
    !insertmacro removeOwnedProtocol SHELL_CONTEXT "${DEEP_LINK_PROTOCOL_KEY}" "$INSTDIR"
    !insertmacro removeOwnedProtocol SHELL_CONTEXT "${UPDATE_PROTOCOL_KEY}" "$INSTDIR"
    # Only stable owns the automatic host setup. Uninstalling a candidate
    # must not restore the shared agent settings from under the stable app.
    !if "${APP_ID}" == "io.opentv.desktop"
      Push $0
      System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", t "1")'
      nsExec::Exec /TIMEOUT=30000 '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\resources\app-server\server\mcp\cleanup-cli.mjs"'
      Pop $0
      System::Call 'kernel32::SetEnvironmentVariable(t "ELECTRON_RUN_AS_NODE", p 0)'
      ${If} $0 != "0"
        DetailPrint "Some local agent settings could not be restored."
      ${EndIf}
      Pop $0
    !endif
  ${EndIf}
!macroend
