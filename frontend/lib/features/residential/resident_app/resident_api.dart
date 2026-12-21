import 'package:saark_bms_frontend/core/network/api_client.dart';

/// Resident-facing data, loaded only from resident-scoped backend APIs.
/// Nothing here is simulated: a value the backend does not have stays null.

/// Issue categories a resident can choose (must match the backend list).
const residentIssueCategories = <String>[
  'Water Supply',
  'Water Tank',
  'Parking',
  'Fire Safety',
  'Home Automation',
  'Maintenance',
  'Security',
  'Other',
];

class ResidentMembership {
  ResidentMembership({
    required this.societyId,
    required this.towerId,
    required this.societyName,
    required this.towerName,
    required this.flatNumber,
    required this.residentType,
    required this.status,
  });

  final String? societyId;
  final String? towerId;
  final String? societyName;
  final String? towerName;
  final String? flatNumber;
  final String? residentType;
  final String? status;

  static String? _clean(dynamic v) {
    final s = v?.toString().trim();
    return s == null || s.isEmpty || s == '-' ? null : s;
  }

  factory ResidentMembership.fromJson(Map<String, dynamic> j) => ResidentMembership(
        societyId: _clean(j['societyId']),
        towerId: _clean(j['towerId']),
        societyName: _clean(j['societyName']),
        towerName: _clean(j['towerName']),
        flatNumber: _clean(j['flatNumber']),
        residentType: _clean(j['residentType']),
        status: _clean(j['status']),
      );
}

class ResidentTank {
  ResidentTank({
    required this.key,
    required this.name,
    required this.location,
    required this.capacityLiters,
    required this.levelPercent,
    required this.availableLiters,
    required this.status,
    required this.isStale,
    required this.lastUpdated,
  });

  final String key;
  final String name;
  final String? location;
  final int? capacityLiters;
  final int? levelPercent;
  final int? availableLiters;

  /// Normal | Low | Full | Empty | Stale | Offline | No data | Unavailable
  final String status;
  final bool isStale;
  final DateTime? lastUpdated;

  bool get hasLevel => levelPercent != null;

  static int? _int(dynamic v) => v is num ? v.round() : int.tryParse('${v ?? ''}');

  factory ResidentTank.fromJson(Map<String, dynamic> j) => ResidentTank(
        key: '${j['key'] ?? ''}',
        name: '${j['name'] ?? 'Water tank'}',
        location: (j['location'] as String?)?.trim().isEmpty ?? true ? null : j['location'] as String,
        capacityLiters: _int(j['capacityLiters']),
        levelPercent: _int(j['levelPercent']),
        availableLiters: _int(j['availableLiters']),
        status: '${j['status'] ?? 'No data'}',
        isStale: j['isStale'] == true,
        lastUpdated: DateTime.tryParse('${j['lastUpdated'] ?? ''}')?.toLocal(),
      );
}

class ResidentTanks {
  ResidentTanks({required this.towerName, required this.tanks, required this.fullPercent, required this.lowPercent});
  final String? towerName;
  final List<ResidentTank> tanks;
  final int fullPercent;
  final int lowPercent;

  factory ResidentTanks.fromJson(Map<String, dynamic> j) {
    final t = j['thresholds'] is Map ? Map<String, dynamic>.from(j['thresholds'] as Map) : const <String, dynamic>{};
    return ResidentTanks(
      towerName: j['towerName']?.toString(),
      tanks: (j['tanks'] as List? ?? const [])
          .whereType<Map>()
          .map((m) => ResidentTank.fromJson(Map<String, dynamic>.from(m)))
          .toList(),
      fullPercent: (t['fullPercent'] as num?)?.round() ?? 85,
      lowPercent: (t['lowPercent'] as num?)?.round() ?? 25,
    );
  }
}

class ResidentIssue {
  ResidentIssue({
    required this.id,
    required this.title,
    required this.category,
    required this.description,
    required this.status,
    required this.response,
    required this.createdAt,
  });

  final String id;
  final String title;
  final String category;
  final String description;
  final String status;
  final String? response;
  final DateTime? createdAt;

  factory ResidentIssue.fromJson(Map<String, dynamic> j) {
    final title = '${j['title'] ?? ''}'.trim();
    return ResidentIssue(
      id: '${j['id'] ?? ''}',
      title: title.isEmpty ? '${j['category'] ?? 'Issue'}' : title,
      category: '${j['category'] ?? ''}',
      description: '${j['description'] ?? ''}',
      status: '${j['status'] ?? 'Submitted'}',
      response: (j['resolutionNotes'] as String?)?.trim().isEmpty ?? true ? null : j['resolutionNotes'] as String,
      createdAt: DateTime.tryParse('${j['createdAt'] ?? ''}')?.toLocal(),
    );
  }
}

/// Resident-friendly name for the backend complaint status.
String residentIssueStatusLabel(String status) {
  switch (status.toLowerCase()) {
    case 'submitted':
      return 'Open';
    case 'under review':
    case 'assigned':
    case 'in progress':
    case 'escalated':
      return 'In progress';
    case 'resolved':
    case 'verified':
    case 'closed':
      return 'Resolved';
    case 'rejected':
      return 'Rejected';
    default:
      return status;
  }
}

class ResidentApi {
  ResidentApi(this.api);
  final ApiClient api;

  Future<ResidentMembership?> membership() async {
    final res = await api.get('/residential/my-membership');
    return res is Map ? ResidentMembership.fromJson(Map<String, dynamic>.from(res)) : null;
  }

  Future<ResidentTanks> tanks() async {
    final res = await api.get('/residential/my-tanks');
    return ResidentTanks.fromJson(Map<String, dynamic>.from(res as Map));
  }

  Future<List<ResidentIssue>> issues() async {
    final res = await api.get('/complaints');
    final list = (res is List ? res : const [])
        .whereType<Map>()
        .map((m) => ResidentIssue.fromJson(Map<String, dynamic>.from(m)))
        .toList()
      ..sort((a, b) => (b.createdAt ?? DateTime(0)).compareTo(a.createdAt ?? DateTime(0)));
    return list;
  }

  Future<void> reportIssue({
    required String title,
    required String category,
    required String description,
    String? location,
  }) async {
    await api.post('/complaints', {
      'title': title.trim(),
      'category': category,
      'description': description.trim(),
      'priority': 'Normal',
      if (location != null && location.trim().isNotEmpty) 'location': location.trim(),
    });
  }

  Future<List<Map<String, dynamic>>> notices(String societyId) async {
    final res = await api.get('/notices?societyId=${Uri.encodeQueryComponent(societyId)}');
    return (res is List ? res : const []).whereType<Map>().map((m) => Map<String, dynamic>.from(m)).toList();
  }
}
