#!/bin/sh
if [ -x /usr/bin/google-chrome-stable ]; then
  exec /usr/bin/google-chrome-stable "$@" 2>/dev/null
fi
exec /usr/bin/chromium "$@" 2>/dev/null
