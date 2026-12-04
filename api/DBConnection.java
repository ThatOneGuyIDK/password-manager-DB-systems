package api;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

/**
 * Database connection entry point for the SecureVault backend.
 */
public final class DBConnection {
    private DBConnection() {
    }

    public static Connection open() throws SQLException {
        String url = System.getenv().getOrDefault(
                "SECUREVAULT_DB_URL",
                "jdbc:mysql://localhost:3307/password_manager?useUnicode=true&characterEncoding=UTF-8&useSSL=false&serverTimezone=UTC");
        String user = System.getenv().getOrDefault("SECUREVAULT_DB_USER", "root");
        String password = System.getenv().getOrDefault("SECUREVAULT_DB_PASSWORD", "");

        return DriverManager.getConnection(url, user, password);
    }
}
