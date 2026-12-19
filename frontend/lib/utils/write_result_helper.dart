import 'package:flutter/material.dart';

class WriteResultSummary {
  final String message;
  final String lifecycleStage;
  final bool isVerifiedOrSim;
  final bool isWarning;

  const WriteResultSummary({
    required this.message,
    this.lifecycleStage = 'Unknown',
    required this.isVerifiedOrSim,
    required this.isWarning,
  });

  static WriteResultSummary fromApiResponse(dynamic res, {int? address, int? value}) {
    if (res is! Map) {
      return const WriteResultSummary(
        message: 'Command outcome unverified (non-authoritative response)',
        lifecycleStage: 'Queued',
        isVerifiedOrSim: false,
        isWarning: true,
      );
    }
    final status = (res['hwWriteStatus'] ?? res['status'] ?? '').toString();
    final wr = res['writeResult'] is Map ? res['writeResult'] as Map : res;
    final observed = wr['observedValue'];
    final requested = wr['requestedValue'] ?? value;
    final persistenceStatus = (res['persistenceStatus'] ?? wr['persistenceStatus'] ?? '').toString();
    final addrLabel = address != null ? 'Reg[$address] ' : '';

    switch (status) {
      case 'verified':
        final persistNote = persistenceStatus == 'error'
            ? ' (hardware verified; DB persistence failed)'
            : '';
        return WriteResultSummary(
          message: '${addrLabel}verified on controller (${observed ?? requested})$persistNote',
          lifecycleStage: 'Success',
          isVerifiedOrSim: true,
          isWarning: persistenceStatus == 'error',
        );
      case 'simulated':
        return WriteResultSummary(
          message: '${addrLabel}updated in Simulation Mode ($requested)',
          lifecycleStage: 'Success',
          isVerifiedOrSim: true,
          isWarning: false,
        );
      case 'saved_local_config':
        return WriteResultSummary(
          message: '${addrLabel}saved as local config (controller offline)',
          lifecycleStage: 'Queued',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'mismatch':
      case 'mismatch_after_ack_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}verification mismatch: requested $requested, observed ${observed ?? "unknown"}',
          lifecycleStage: 'Failed',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'unverified_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}FC06 ACK received, but FC03 verification timed out (unverified)',
          lifecycleStage: 'Failed',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'observed_after_ack_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}FC06 ACK timed out; value $observed observed later (causal execution uncertain)',
          lifecycleStage: 'Failed',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'rejected':
      case 'cancelled':
        return WriteResultSummary(
          message: '${addrLabel}command rejected before transmission',
          lifecycleStage: 'Failed',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'unknown':
      case 'transport_error':
      default:
        return WriteResultSummary(
          message: '${addrLabel}execution uncertain (${wr['failureReason'] ?? (status.isEmpty ? 'awaiting verification' : status)})',
          lifecycleStage: 'Failed',
          isVerifiedOrSim: false,
          isWarning: true,
        );
    }
  }

  SnackBar toSnackBar() {
    return SnackBar(
      content: Text(message),
      backgroundColor: isWarning ? Colors.orange.shade800 : null,
      duration: Duration(seconds: isWarning ? 4 : 2),
    );
  }
}
