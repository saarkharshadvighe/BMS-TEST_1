import 'package:flutter/material.dart';
import 'business_role_shell.dart';

/// Builder / Sub-builder workspace. The layout, sidebar and quick actions come
/// from [BusinessRoleShell] and business_role_config.dart, so the Builder admin
/// gets the Distributor-style dashboard with limited authority.
class BuilderShell extends StatelessWidget {
  final String? builderId;
  final String? builderName;
  final String? organisationId;
  final String? organisationName;
  final String? parentName;
  final bool isSubBuilder;
  final bool standalone;

  const BuilderShell({
    super.key,
    this.builderId,
    this.builderName,
    this.organisationId,
    this.organisationName,
    this.parentName,
    this.isSubBuilder = false,
    this.standalone = false,
  });

  @override
  Widget build(BuildContext context) => BusinessRoleShell(
        builderBranch: true,
        businessId: builderId,
        businessName: builderName,
        organisationId: organisationId,
        organisationName: organisationName,
        parentName: parentName,
        isSubEntity: isSubBuilder,
        standalone: standalone,
      );
}
