import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/business_dashboard_kit.dart';

/// Scoped network tree helpers for business workspaces (Distributor,
/// Organisation, Sub-organisation, Builder, Sub-builder), from
/// GET /hierarchy/network: a tree rooted at the signed-in business with real
/// counts per node. Used by the workspace overview (totals and breakdown
/// table) and by the Network Hierarchy column explorer
/// (HierarchyExplorerScreen with networkScoped). Scope is enforced by the
/// backend, which also leaves out removed businesses.

String networkNodeTypeLabel(String? type) => switch (type) {
      'distributor' => 'Distributor',
      'organisation' => 'Organisation',
      'sub_organisation' => 'Sub-organisation',
      'builder' => 'Builder',
      'sub_builder' => 'Sub-builder',
      'society' => 'Society',
      'tower' => 'Tower',
      _ => 'Node',
    };

int networkCount(Map node, String key) => (node['counts'] is Map ? (node['counts'][key] as num?)?.toInt() : null) ?? 0;

List<Map<String, dynamic>> networkChildren(Map node) =>
    (node['children'] as List? ?? const []).whereType<Map>().map((c) => Map<String, dynamic>.from(c)).toList();

/// The node with [id] in [tree], or null.
Map<String, dynamic>? findNetworkNode(Map<String, dynamic> tree, String? id) {
  if (id == null || tree['id']?.toString() == id) return id == null ? null : tree;
  for (final c in networkChildren(tree)) {
    final hit = findNetworkNode(c, id);
    if (hit != null) return hit;
  }
  return null;
}

/// Loads the network tree once; re-rooted at [rootId] when given and found.
Future<Map<String, dynamic>> loadNetworkTree(BuildContext context, {String? rootId}) async {
  final res = await context.read<AuthProvider>().api.get('/hierarchy/network');
  final tree = Map<String, dynamic>.from(res as Map);
  return findNetworkNode(tree, rootId) ?? tree;
}

/// Overview table: one row per direct child business of [root] (name, type,
/// societies, flats, residents, open issues, administrator status).
class NetworkBreakdownTable extends StatelessWidget {
  final Map<String, dynamic> root;
  const NetworkBreakdownTable({super.key, required this.root});

  @override
  Widget build(BuildContext context) {
    final rows = networkChildren(root).where((c) => c['type'] != 'society' && c['type'] != 'tower').toList();
    if (rows.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 8),
        child: Text('No businesses under this workspace yet.', style: TextStyle(color: BmsColors.secondaryText)),
      );
    }
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: DataTable(
        key: const ValueKey('network-breakdown'),
        headingRowHeight: 36,
        dataRowMinHeight: 36,
        dataRowMaxHeight: 44,
        columns: const [
          DataColumn(label: Text('Name')),
          DataColumn(label: Text('Type')),
          DataColumn(label: Text('Societies'), numeric: true),
          DataColumn(label: Text('Flats'), numeric: true),
          DataColumn(label: Text('Residents'), numeric: true),
          DataColumn(label: Text('Open issues'), numeric: true),
          DataColumn(label: Text('Admin status')),
        ],
        rows: [
          for (final r in rows)
            DataRow(cells: [
              DataCell(Text(r['name']?.toString() ?? '')),
              DataCell(Text(networkNodeTypeLabel(r['type']?.toString()))),
              DataCell(Text('${networkCount(r, 'societies')}')),
              DataCell(Text('${networkCount(r, 'flats')}')),
              DataCell(Text('${networkCount(r, 'residents')}')),
              DataCell(Text('${networkCount(r, 'openIssues')}')),
              DataCell(Text(r['adminStatus']?.toString() ?? '—')),
            ]),
        ],
      ),
    );
  }
}
