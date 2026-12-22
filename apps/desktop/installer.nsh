; SwayDown keeps its data in the folder it is installed in. Updating starts by running the
; old version's uninstaller, which normally deletes that whole folder. This version of the
; step removes only what the installer put there, so the data stays, and so does anything
; else somebody saved in the folder.

!macro customRemoveFiles
  SetOutPath $TEMP

  Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\icudtl.dat"
  Delete "$INSTDIR\vk_swiftshader_icd.json"
  Delete "$INSTDIR\LICENSE.electron.txt"
  Delete "$INSTDIR\LICENSES.chromium.html"
  Delete "$INSTDIR\uninstallerIcon.ico"
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"

  ${IfNot} ${isUpdated}
  ${AndIfNot} ${Silent}
  ${AndIf} ${FileExists} "$INSTDIR\data\*.*"
    MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Also delete your SwayDown data?$\r$\n$\r$\nThat is your YouTube sign-in, your settings and the list of downloads. The videos you downloaded are kept either way." /SD IDNO IDNO keepData
    RMDir /r "$INSTDIR\data"
    keepData:
  ${EndIf}

  ; Without /r this only removes the folder when nothing is left in it.
  RMDir "$INSTDIR"
!macroend
