/// Canonical Indian Standard Time (Asia/Kolkata, UTC+05:30) formatter.
/// Does not depend on browser or OS local timezone.
class IstTime {
  static const Duration _istOffset = Duration(hours: 5, minutes: 30);
  static const List<String> _months = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];

  static DateTime? parseToIst(String? iso) {
    if (iso == null || iso.trim().isEmpty) return null;
    final dt = DateTime.tryParse(iso.trim());
    if (dt == null) return null;
    return dt.toUtc().add(_istOffset);
  }

  /// Formats as "hh:mm:ss a" in IST (e.g. "12:00:00 AM", "03:45:20 PM").
  static String formatTime12h(String? iso) {
    final ist = parseToIst(iso);
    if (ist == null) return '--';
    return formatDateTimeToTime12h(ist);
  }

  static String formatDateTimeToTime12h(DateTime istShifted) {
    final h24 = istShifted.hour;
    final ampm = h24 >= 12 ? 'PM' : 'AM';
    final h12 = h24 % 12 == 0 ? 12 : h24 % 12;
    final hh = h12.toString().padLeft(2, '0');
    final mm = istShifted.minute.toString().padLeft(2, '0');
    final ss = istShifted.second.toString().padLeft(2, '0');
    return '$hh:$mm:$ss $ampm';
  }

  static String formatShortTime12h(String? iso) {
    final ist = parseToIst(iso);
    if (ist == null) return '--';
    final h24 = ist.hour;
    final ampm = h24 >= 12 ? 'PM' : 'AM';
    final h12 = h24 % 12 == 0 ? 12 : h24 % 12;
    final mm = ist.minute.toString().padLeft(2, '0');
    return '$h12:$mm $ampm';
  }

  /// Formats as "dd MMM yyyy, hh:mm:ss a" in IST (e.g. "22 Dec 2026, 03:45:20 PM").
  static String formatDateTime12h(String? iso) {
    final ist = parseToIst(iso);
    if (ist == null) return '--';
    final dd = ist.day.toString().padLeft(2, '0');
    final mon = _months[ist.month - 1];
    final yyyy = ist.year;
    return '$dd $mon $yyyy, ${formatDateTimeToTime12h(ist)}';
  }
}
