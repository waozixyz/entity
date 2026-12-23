ZIRAN ?= ../../ziran/ziran
.PHONY: test
test:
	node --experimental-strip-types --test tests/*.test.mjs
	$(ZIRAN) run backup.test.ts
	$(ZIRAN) run encryption.test.ts
	$(ZIRAN) run theme.test.ts
	$(ZIRAN) run game-best.test.ts

.PHONY: check
check:
	cd ../../ziran && npm run check:entity
	$(MAKE) test

.PHONY: check-profile-sync
check-profile-sync:
	$(MAKE) -C ../mesh-server build
	$(ZIRAN) build tests/profile-sync-device.ts --sdk-from . --target native -o build/profile-sync-device
	python3 -B tests/profile-sync.py
