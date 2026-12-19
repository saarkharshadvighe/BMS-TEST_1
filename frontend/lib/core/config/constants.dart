class AppConstants {
  static const String appName = 'SAARK BMS';
  static const String defaultDistributor = 'Saark Exploration Private Limited';
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://localhost:3000',
  );
}
