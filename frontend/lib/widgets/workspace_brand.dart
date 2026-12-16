import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../providers/branding_provider.dart';

class WorkspaceBrand extends StatelessWidget {
  const WorkspaceBrand({super.key});
  @override
  Widget build(BuildContext context) {
    final brand = context.watch<BrandingProvider>();
    final url = brand.logoUrl;
    const icon = Icon(Icons.apartment_rounded, color: Colors.white);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      if (url == null || url.isEmpty) icon else Image.network(url, width: 30, height: 30, fit: BoxFit.contain, errorBuilder: (context, error, stackTrace) => icon),
      const SizedBox(width: 10),
      Flexible(child: Text(brand.displayName, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.bold))),
    ]);
  }
}
