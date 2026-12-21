import 'package:flutter/material.dart';
import 'distributor_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/organisation_portal_screen.dart';
import 'package:saark_bms_frontend/features/hierarchy/presentation/builder_portal_screen.dart';

class BusinessCategoryScreen extends StatelessWidget {
  const BusinessCategoryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    const navy = Color(0xFF0B202D);
    const teal = Color(0xFF0D9488);

    return Scaffold(
      backgroundColor: const Color(0xFFF1F5F9),
      appBar: AppBar(
        backgroundColor: navy,
        foregroundColor: Colors.white,
        title: const Row(
          children: [
            Icon(Icons.apartment_rounded, color: Color(0xFF5EEAD4)),
            SizedBox(width: 10),
            Text('SAARK BMS', style: TextStyle(fontWeight: FontWeight.bold)),
          ],
        ),
      ),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 920),
            child: Column(
              children: [
                const Text(
                  'Select your business category',
                  style: TextStyle(
                      fontSize: 26, fontWeight: FontWeight.bold, color: navy),
                ),
                const SizedBox(height: 8),
                const Text(
                  'Choose how you partner with or manage properties on SAARK BMS.',
                  style: TextStyle(fontSize: 14, color: Color(0xFF64748B)),
                ),
                const SizedBox(height: 32),
                LayoutBuilder(
                  builder: (ctx, c) {
                    final wide = c.maxWidth > 700;
                    final cards = [
                      _CategoryCard(
                        icon: Icons.hub_outlined,
                        title: 'Distributor',
                        subtitle: 'Manage your business network.',
                        accent: teal,
                        onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => const DistributorPortalScreen(),
                            ),
                          );
                        },
                      ),
                      _CategoryCard(
                        icon: Icons.corporate_fare,
                        title: 'Organisation',
                        subtitle: 'Manage organisations, builders and societies.',
                        accent: const Color(0xFF142D3B),
                        onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => const OrganisationPortalScreen(),
                            ),
                          );
                        },
                      ),
                      _CategoryCard(
                        icon: Icons.engineering_outlined,
                        title: 'Builder',
                        subtitle: 'Manage projects and societies.',
                        accent: const Color(0xFF142D3B),
                        onTap: () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => const BuilderPortalScreen(),
                            ),
                          );
                        },
                      ),
                    ];
                    if (wide) {
                      return Row(
                        children: cards
                            .map((card) => Expanded(
                                  child: Padding(
                                    padding: const EdgeInsets.symmetric(
                                        horizontal: 10),
                                    child: card,
                                  ),
                                ))
                            .toList(),
                      );
                    }
                    return Column(
                      children: cards
                          .map((card) => Padding(
                                padding: const EdgeInsets.only(bottom: 16),
                                child: card,
                              ))
                          .toList(),
                    );
                  },
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _CategoryCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final Color accent;
  final VoidCallback onTap;

  const _CategoryCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.accent,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return InkWell(
      borderRadius: BorderRadius.circular(14),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.all(24),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: accent.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(icon, color: accent, size: 28),
            ),
            const SizedBox(height: 18),
            Text(title,
                style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF0B202D))),
            const SizedBox(height: 6),
            Text(subtitle,
                style:
                    const TextStyle(fontSize: 13, color: Color(0xFF64748B))),
            const SizedBox(height: 16),
            Row(
              children: [
                Text('Continue',
                    style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: accent)),
                const SizedBox(width: 4),
                Icon(Icons.arrow_forward, size: 15, color: accent),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
