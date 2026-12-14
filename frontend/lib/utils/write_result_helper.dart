import 'package:flutter/material.dart';

class WriteResultSummary {
  final String message;
  final bool isVerifiedOrSim;
  final bool isWarning;

  const WriteResultSummary({
    required this.message,
    required this.isVerifiedOrSim,
    required this.isWarning,
  });

  static WriteResultSummary fromApiResponse(dynamic res, {int? address, int? value}) {
    if (res is! Map) {
      return const WriteResultSummary(
        message: 'Command submitted',
        isVerifiedOrSim: true,
        isWarning: false,
      );
    }
    final status = (res['hwWriteStatus'] ?? res['status'] ?? '').toString();
    final wr = res['writeResult'] is Map ? res['writeResult'] as Map : res;
    final observed = wr['observedValue'];
    final requested = wr['requestedValue'] ?? value;
    final addrLabel = address != null ? 'Reg[$address] ' : '';

    switch (status) {
      case 'verified':
        return WriteResultSummary(
          message: '${addrLabel}verified on controller (${observed ?? requested})',
          isVerifiedOrSim: true,
          isWarning: false,
        );
      case 'simulated':
        return WriteResultSummary(
          message: '${addrLabel}updated in Simulation Mode ($requested)',
          isVerifiedOrSim: true,
          isWarning: false,
        );
      case 'saved_local_config':
        return WriteResultSummary(
          message: '${addrLabel}saved as local config (controller offline)',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'mismatch':
      case 'mismatch_after_ack_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}verification mismatch: requested $requested, observed ${observed ?? "unknown"}',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'unverified_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}FC06 ACK received, but FC03 verification timed out (unverified)',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'observed_after_ack_timeout':
        return WriteResultSummary(
          message:
              '${addrLabel}FC06 ACK timed out; value $observed observed later (causal execution uncertain)',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'rejected':
      case 'cancelled':
        return WriteResultSummary(
          message: '${addrLabel}command rejected before transmission',
          isVerifiedOrSim: false,
          isWarning: true,
        );
      case 'unknown':
      case 'transport_error':
      default:
        return WriteResultSummary(
          message: '${addrLabel}execution uncertain (${wr['failureReason'] ?? status})',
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
