#!/bin/bash
for V in apk play; do
  echo "=== $V"
  adb uninstall br.com.paulo.player </dev/null >/dev/null 2>&1
  adb install -r tools/test/atv-$V.apk </dev/null
  adb logcat -c </dev/null
  adb shell "am start -a android.intent.action.VIEW -d 'mitreiptv://ativar?c=TESTE2026'" </dev/null
  sleep 40
  mkdir -p out; adb exec-out screencap -p </dev/null > out/$V.png
  adb logcat -d </dev/null | grep -E "FATAL|AndroidRuntime|VerifyError|Console" | head -20
  adb shell pidof br.com.paulo.player </dev/null || echo SEM_PROCESSO
done
echo FIM_TESTE
