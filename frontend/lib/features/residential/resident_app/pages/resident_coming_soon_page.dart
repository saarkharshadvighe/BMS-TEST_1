import 'package:flutter/material.dart';

import '../resident_theme.dart';

/// Placeholder for a resident feature that is not connected yet. It shows no data.
class ResidentComingSoonPage extends StatelessWidget {
  const ResidentComingSoonPage({super.key, required this.icon, required this.title, required this.description});
  final IconData icon;
  final String title;
  final String description;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 520),
          child: Container(
            padding: const EdgeInsets.all(32),
            decoration: BoxDecoration(
              color: Colors.white,
              borderRadius: BorderRadius.circular(RSpace.heroRadius),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(color: RColors.teal.withValues(alpha: 0.1), shape: BoxShape.circle),
                  child: Icon(icon, size: 40, color: RColors.teal),
                ),
                const SizedBox(height: 18),
                Text(title,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: RColors.ink)),
                const SizedBox(height: 10),
                Text(description,
                    textAlign: TextAlign.center,
                    style: const TextStyle(fontSize: 14, height: 1.5, color: RColors.muted)),
                const SizedBox(height: 18),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  decoration: BoxDecoration(color: RColors.pageBg, borderRadius: BorderRadius.circular(20)),
                  child: const Text('Planned for a future update',
                      style: TextStyle(color: RColors.muted, fontWeight: FontWeight.w600, fontSize: 12)),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
