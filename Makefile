ZIRAN ?= ../../ziran/ziran/ziran
# Folders, session and network of its own: a test must not open the user's records.
PRIVATE = ../../ziran/ziran/tools/private-app
# The cache stays with the checkout; library paths come from the caller
# environment, so nothing machine-specific is written here.
RUN = $(PRIVATE) env XDG_CACHE_HOME=$(CURDIR)/build/test-cache \
	PKG_CONFIG_PATH="$(PKG_CONFIG_PATH)" LD_LIBRARY_PATH="$(LD_LIBRARY_PATH)" \
	SQLITE_HOME="$(SQLITE_HOME)" $(ZIRAN) run
.PHONY: test
test:
	node --experimental-strip-types --test tests/*.test.mjs
	$(RUN) backup.test.ts
	$(RUN) password-status.test.ts
	$(RUN) pairing-status.test.ts
	$(RUN) encryption.test.ts
	$(RUN) theme.test.ts
	$(RUN) game-best.test.ts

.PHONY: check
check: typecheck
	$(MAKE) test

.PHONY: typecheck
typecheck:
	python3 ../../ziran/ziran/tools/check-installed-types.py tsconfig.json
	$(ZIRAN) check entity.tsx

.PHONY: check-profile-sync
check-profile-sync:
	$(MAKE) -C ../mesh-server build
	$(ZIRAN) build tests/profile-sync-device.ts --sdk-from . --target native -o build/profile-sync-device
	python3 -B tests/profile-sync.py

# Two devices pair over a private network of this test, without a node.
.PHONY: check-lan-pairing
check-lan-pairing:
	$(ZIRAN) build tests/lan-pairing-device.ts --sdk-from . --target native -o build/lan-pairing-device
	python3 -B tests/lan-pairing.py
