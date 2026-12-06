package api;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

/**
 * Database connection entry point for the SecureVault backend.
 * Uses only JDBC; no token tables or application DDL are created.
 */
public final class DBConnection {
    private DBConnection() {
    }

    public static Connection open() throws SQLException {
        String explicitUrl = firstEnv("DB_JDBC_URL", "DATABASE_URL");
        if (explicitUrl != null && !explicitUrl.isBlank()) {
            return DriverManager.getConnection(explicitUrl, env("DB_USER", ""), env("DB_PASSWORD", ""));
        }

        String database = env("DB_NAME", "password_manager");

        // Google Cloud SQL MySQL socket factory mode.
        String cloudSqlInstance = firstEnv("CLOUD_SQL_INSTANCE", "GCP_CLOUD_SQL_INSTANCE");
        if (cloudSqlInstance != null && !cloudSqlInstance.isBlank()) {
            String socketFactory = env("CLOUD_SQL_SOCKET_FACTORY", "com.google.cloud.sql.mysql.SocketFactory");
            String url = "jdbc:mysql:///" + database
                    + "?cloudSqlInstance=" + cloudSqlInstance
                    + "&socketFactory=" + socketFactory
                    + "&serverTimezone=UTC";
            return DriverManager.getConnection(url, env("DB_USER", ""), env("DB_PASSWORD", ""));
        }

        // Direct TCP mode (local MySQL, Cloud SQL proxy, or Cloud SQL public IP).
        String host = env("DB_HOST", "127.0.0.1");
        String port = env("DB_PORT", "3306");
        String url = "jdbc:mysql://" + host + ":" + port
                + "/" + database
                + "?serverTimezone=UTC"
                + "&allowPublicKeyRetrieval=true"
                + "&useSSL=" + env("DB_USE_SSL", "false");
        return DriverManager.getConnection(url, env("DB_USER", ""), env("DB_PASSWORD", ""));
    }

    private static String env(String name, String defaultValue) {
        String value = System.getenv(name);
        return value == null || value.isBlank() ? defaultValue : value;
    }

    private static String firstEnv(String first, String second) {
        String value = System.getenv(first);
        if (value != null && !value.isBlank()) return value;
        value = System.getenv(second);
        return value == null || value.isBlank() ? null : value;
    }
}
