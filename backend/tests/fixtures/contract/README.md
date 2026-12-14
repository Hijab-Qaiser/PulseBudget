# Contract fixtures (test data, NOT QNX measurements)

These JSON files were produced by compiling the **real** `native/src/engine.cpp`
against a host-side shim of the QNX kernel calls (`native/tests/qnx_shim`) and
running it on the development PC:

```
cd native
make contract-fixtures      # requires a host g++ (e.g. MinGW-w64: mingw32-make contract-fixtures)
```

They exist only to verify that the backend can ingest the exact document
shape the engine writes (`pulsebudget.engine.result` v1). The shim is not QNX,
and every timing value is meaningless. The fixtures are labelled three ways:

* `"data_source": "host_shim_test_fixture"`. The contract driver
  (`native/tests/contract_driver.cpp`) replaces the engine's
  `qnx_native_engine` label before writing.
* `"provenance": "HOST SHIM TEST FIXTURE - ... NOT a QNX measurement"`.
* `environment.sysname` is `HOST-SHIM`.

The backend's QNX executor accepts only documents labelled `qnx_native_engine`
(error `unexpected_data_source` otherwise), so a fixture can never be stored as a
measurement. Never present these files as QNX results.

`shim_pool_overload.json` shows the private-pool behaviour the shim models.
It follows what real QNX 8.0 did in the QEMU guest (see `docs/ENGINE.md`):

* A full pool makes `MsgSendPulse()` return `-1`/`EAGAIN` and the pulse is not
  queued, so `send_failed` > 0 and `not_observed_before_drain_timeout` = 0.
* The exhaustion semaphore follows the documented `rearm_threshold` rule.
