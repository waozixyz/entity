ZIRAN ?= ../../ziran/ziran
# Folders, session and network of its own: a test must not open the user's records.
PRIVATE = ../../ziran/tools/private-app
.PHONY: test
test:
	node --experimental-strip-types --test tests/*.test.mjs
	$(PRIVATE) $(ZIRAN) run backup.test.ts
	$(PRIVATE) $(ZIRAN) run encryption.test.ts
	$(PRIVATE) $(ZIRAN) run theme.test.ts
	$(PRIVATE) $(ZIRAN) run game-best.test.ts

.PHONY: check
check:
	cd ../../ziran && npm run check:entity
	$(MAKE) test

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
