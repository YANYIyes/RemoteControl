@echo off
set "JAVA_TOOL_OPTIONS=-Dfile.encoding=UTF-8"
set "GRADLE_OPTS=-Dhttp.proxyHost=127.0.0.1 -Dhttp.proxyPort=10809 -Dhttps.proxyHost=127.0.0.1 -Dhttps.proxyPort=10809"
cd /d C:\远程控制\android
call gradlew.bat assembleRelease --no-daemon %*
