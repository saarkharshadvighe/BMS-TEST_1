import 'package:flutter/material.dart';
import 'business_role_shell.dart';

/// Organisation / Sub-organisation workspace. The layout, sidebar and quick
/// actions come from [BusinessRoleShell] and business_role_config.dart, so the
/// Organisation admin gets the Distributor-style dashboard with limited authority.
class OrganisationShell extends StatelessWidget {
  final String? organisationId;
  final String? organisationName;
  final String? parentName;
  final bool isSubOrganisation;

  const OrganisationShell({
    super.key,
    this.organisationId,
    this.organisationName,
    this.parentName,
    this.isSubOrganisation = false,
  });

  @override
  Widget build(BuildContext context) => BusinessRoleShell(
        builderBranch: false,
        businessId: organisationId,
        businessName: organisationName,
        parentName: parentName,
        isSubEntity: isSubOrganisation,
      );
}
