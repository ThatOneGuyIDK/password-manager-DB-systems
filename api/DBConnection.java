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
        String host = System.getenv("DB_HOST");
        String user = System.getenv("DB_USER");
        String password = System.getenv("DB_PASSWORD");
        String database = System.getenv("DB_NAME");
        String port = System.getenv("DB_PORT");

    String url = "jdbc:mysql://" + host + ":" + port
            + "/" + database
            + "?allowPublicKeyRetrieval=true";

        return DriverManager.getConnection(url, user, password);
    }
}
    
    