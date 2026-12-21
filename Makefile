ZIRAN ?= ../../ziran/ziran
.PHONY: test
test:
	node --experimental-strip-types --test tests/*.test.mjs
	$(ZIRAN) run backup.test.ts
	$(ZIRAN) run encryption.test.ts
