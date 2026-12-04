package api;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;

public class DBConnectionTest {
    public static void main(String[] args) {

        try (Connection conn = DBConnection.open();
             PreparedStatement stmt = conn.prepareStatement("SELECT COUNT(*) FROM `user`");
             ResultSet rs = stmt.executeQuery()) {

            System.out.println("Database connection successful!");

            if (rs.next()) {
                System.out.println("Total users: " + rs.getInt(1));
            }
        }

        catch (SQLException e) {
            System.out.println("Database connection failed!");
            e.printStackTrace();
        }
    }
}
