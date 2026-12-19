import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:saark_bms_frontend/features/auth/state/auth_provider.dart';
import 'package:saark_bms_frontend/shared/ui/status_badge.dart';

class DistributorsDirectoryScreen extends StatefulWidget {
  const DistributorsDirectoryScreen({super.key});

  @override
  State<DistributorsDirectoryScreen> createState() =>
      _DistributorsDirectoryScreenState();
}

class _DistributorsDirectoryScreenState
    extends State<DistributorsDirectoryScreen> {
  bool _loading = true;
  List<dynamic> _items = [];
  String _search = '';

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final res = await context.read<AuthProvider>().api.get('/distributors');
      if (!mounted) return;
      setState(() {
        _items = res as List<dynamic>;
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final filtered = _items.where((d) {
      if (_search.isEmpty) return true;
      final q = _search.toLowerCase();
      return (d['name'] ?? '').toString().toLowerCase().contains(q) ||
          (d['region'] ?? '').toString().toLowerCase().contains(q);
    }).toList();

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 20, 24, 12),
          child: Row(
            children: [
              const Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Approved Distributors',
                        style: TextStyle(
                            fontSize: 22, fontWeight: FontWeight.bold)),
                    Text('Directory of active distributor workspaces',
                        style: TextStyle(color: Color(0xFF64748B))),
                  ],
                ),
              ),
              SizedBox(
                width: 240,
                child: TextField(
                  decoration: const InputDecoration(
                    hintText: 'Search distributors...',
                    prefixIcon: Icon(Icons.search, size: 18),
                    isDense: true,
                    border: OutlineInputBorder(),
                  ),
                  onChanged: (v) => setState(() => _search = v),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const Center(child: CircularProgressIndicator())
              : filtered.isEmpty
                  ? const Center(child: Text('No distributors found.'))
                  : ListView.separated(
                      padding: const EdgeInsets.all(24),
                      itemCount: filtered.length,
                      separatorBuilder: (_, __) => const Divider(height: 1),
                      itemBuilder: (_, i) {
                        final d = filtered[i];
                        return ListTile(
                          leading: const CircleAvatar(
                            backgroundColor: Color(0xFF0D9488),
                            child: Icon(Icons.hub_outlined, color: Colors.white),
                          ),
                          title: Text(d['name'] ?? '',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w600)),
                          subtitle: Text(
                              'Code: ${d['code'] ?? '-'} • Region: ${d['region'] ?? '-'} • Contact: ${d['contact'] ?? '-'}'),
                          trailing: StatusBadge.enabled(d['isEnabled'] == true),
                        );
                      },
                    ),
        ),
      ],
    );
  }
}
