import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/features/equipment/presentation/helpers/write_result_helper.dart';

void main() {
  test('WriteResultSummary distinguishes verified, simulated, mismatch, timeout, and offline outcomes', () {
    final verified = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'verified', 'writeResult': {'requestedValue': 1, 'observedValue': 1}},
      address: 157,
      value: 1,
    );
    expect(verified.isVerifiedOrSim, isTrue);
    expect(verified.isWarning, isFalse);
    expect(verified.message, contains('verified on controller'));

    final mismatch = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'mismatch', 'writeResult': {'requestedValue': 1, 'observedValue': 0}},
      address: 157,
      value: 1,
    );
    expect(mismatch.isVerifiedOrSim, isFalse);
    expect(mismatch.isWarning, isTrue);
    expect(mismatch.message, contains('mismatch'));

    final unverifiedTimeout = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'unverified_timeout'},
      address: 157,
      value: 1,
    );
    expect(unverifiedTimeout.isWarning, isTrue);
    expect(unverifiedTimeout.message, contains('unverified'));

    final observedAfterTimeout = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'observed_after_ack_timeout', 'writeResult': {'observedValue': 1}},
      address: 157,
      value: 1,
    );
    expect(observedAfterTimeout.isWarning, isTrue);
    expect(observedAfterTimeout.message, contains('causal execution uncertain'));

    final sim = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'simulated'},
      address: 157,
      value: 1,
    );
    expect(sim.isVerifiedOrSim, isTrue);
    expect(sim.message, contains('Simulation Mode'));

    // C44 + C45: Non-authoritative / HTTP 200 without verification must never show premature success
    final unauth = WriteResultSummary.fromApiResponse({'ok': true});
    expect(unauth.isVerifiedOrSim, isFalse);
    expect(unauth.isWarning, isTrue);
    expect(unauth.lifecycleStage, 'Failed');

    // Persistence failure reported separately from verified hardware write
    final dbErr = WriteResultSummary.fromApiResponse(
      {'hwWriteStatus': 'verified', 'persistenceStatus': 'error', 'writeResult': {'observedValue': 90}},
      address: 253,
      value: 90,
    );
    expect(dbErr.isVerifiedOrSim, isTrue);
    expect(dbErr.isWarning, isTrue);
    expect(dbErr.message, contains('DB persistence failed'));
  });
}
