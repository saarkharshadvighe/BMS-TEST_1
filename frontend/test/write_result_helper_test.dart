import 'package:flutter_test/flutter_test.dart';
import 'package:saark_bms_frontend/utils/write_result_helper.dart';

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
  });
}
