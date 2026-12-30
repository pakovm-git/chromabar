# -*- coding: utf-8-unix -*-

EXTENSION   = chromabar@pakovm-git
PACK_FILE   = $(EXTENSION).shell-extension.zip
INSTALL_DIR = ~/.local/share/gnome-shell/extensions/$(EXTENSION)

check:
	oxlint --deny-warnings *.js tests/*.js
	$(MAKE) test

test:
	gjs -m tests/policy.js

clean:
	rm -f $(PACK_FILE)

install:
	mkdir -p $(INSTALL_DIR)
	cp -f extension.js blur.js seamlessOverview.js policy.js stylesheet.css metadata.json COPYING COPYING.seamless-overview AUTHORS.md $(INSTALL_DIR)

pack:
	$(MAKE) check clean
	gnome-extensions pack --extra-source=seamlessOverview.js --extra-source=COPYING.seamless-overview --extra-source=blur.js --extra-source=policy.js --extra-source=COPYING --extra-source=AUTHORS.md

run:
	dbus-run-session gnome-shell --devkit --wayland

.PHONY: check test clean install pack run
