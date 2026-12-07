package api;

import java.lang.reflect.Method;
import java.sql.CallableStatement;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
AI Disclaimer: AI wrote headers based on UI connection in AIP controller java for handwritten commands to be filled in by hand so that all DB connection was handled by hand and not AI
**/

/** JDBC operations for the SecureVault MariaDB schema. */
public class DBFunctionality {
    private final Connection connection;
    private final TokenService tokens;

    /** Supply a request-scoped JDBC connection (do not share one concurrently). */
    public DBFunctionality(Connection connection) {
        this(connection, TokenService.fromEnvironment());
    }

    public DBFunctionality(Connection connection, TokenService tokens) {
        this.connection = connection;
        this.tokens = tokens;
    }

    @FunctionalInterface
    private interface SqlWork<T> { T run() throws Exception; }

    private Map<String, Object> success() { return result(true, null); }

    private Map<String, Object> result(boolean ok, String message) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", ok);
        if (message != null) out.put(ok ? "message" : "error", message);
        return out;
    }

    private Map<String, Object> failure(String message) {
        return result(false, message);
    }

    private Map<String, Object> databaseFailure() {
        // Do not return SQL, connection details, or credential data to callers.
        return failure("Database operation failed");
    }

    private static Map<String, Object> row(ResultSet rs) throws SQLException {
        Map<String, Object> out = new LinkedHashMap<>();
        ResultSetMetaData meta = rs.getMetaData();
        for (int i = 1; i <= meta.getColumnCount(); i++) {
            Object value = rs.getObject(i);
            if (value instanceof Timestamp timestamp) value = timestamp.toString();
            out.put(meta.getColumnLabel(i), value);
        }
        return out;
    }

    private static long asLong(Object value) {
        if (value instanceof Number number) return number.longValue();
        return Long.parseLong(String.valueOf(value));
    }

    private static String asString(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    private static void bind(PreparedStatement ps, List<?> values) throws SQLException {
        for (int i = 0; i < values.size(); i++) ps.setObject(i + 1, values.get(i));
    }

    private List<Map<String, Object>> queryRows(String sql, List<?> values) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            bind(ps, values);
            try (ResultSet rs = ps.executeQuery()) {
                List<Map<String, Object>> rows = new ArrayList<>();
                while (rs.next()) rows.add(row(rs));
                return rows;
            }
        }
    }

    private int update(String sql, Object... values) throws SQLException {
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            for (int i = 0; i < values.length; i++) ps.setObject(i + 1, values[i]);
            return ps.executeUpdate();
        }
    }

    private <T> T transaction(SqlWork<T> work) throws Exception {
        boolean oldAutoCommit = connection.getAutoCommit();
        connection.setAutoCommit(false);
        try {
            T value = work.run();
            if (value instanceof Map<?, ?> map && Boolean.FALSE.equals(map.get("success"))) {
                connection.rollback();
                return value;
            }
            connection.commit();
            return value;
        } catch (Exception e) {
            try { connection.rollback(); } catch (SQLException ignored) { }
            throw e;
        } finally {
            connection.setAutoCommit(oldAutoCommit);
        }
    }

    /* Uses jBCrypt if it is on the runtime classpath. Reflection keeps this
       source compilable with the JDK alone; the bcrypt JAR is still required
       when these authentication methods run. */
    private static String bcryptHash(String value) throws Exception {
        Class<?> bcrypt = Class.forName("org.mindrot.jbcrypt.BCrypt");
        Method gensalt = bcrypt.getMethod("gensalt", int.class);
        Method hashpw = bcrypt.getMethod("hashpw", String.class, String.class);
        String salt = (String) gensalt.invoke(null, 12);
        return (String) hashpw.invoke(null, value, salt);
    }

    private static boolean bcryptMatches(String value, String hash) throws Exception {
        Class<?> bcrypt = Class.forName("org.mindrot.jbcrypt.BCrypt");
        Method checkpw = bcrypt.getMethod("checkpw", String.class, String.class);
        return (Boolean) checkpw.invoke(null, value, hash);
    }

    private static String credentialSql() {
        return """
            SELECT c.cred_id AS credential_id, c.user_id,
                   s.name AS site_name, s.url, un.username, un.email,
                   c.encrypted_password, cat.category_name, c.notes,
                   c.date_added AS created_at
            FROM credential c
            JOIN site s ON s.site_id = c.site_id
            JOIN username un ON un.username_id = c.username_id
            LEFT JOIN category cat ON cat.category_id = s.category_id
            WHERE c.user_id = ?
            """;
    }

    private Map<String, Object> credentialList(String sql, List<?> params) {
        try {
            List<Map<String, Object>> credentials = queryRows(sql, params);
            for (Map<String, Object> cred : credentials) {
                cred.put("is_favorite", false);
                Object date = cred.get("created_at");
                cred.put("updated_at", date);
                cred.put("last_accessed", date);
            }
            Map<String, Object> out = success();
            out.put("credentials", credentials);
            return out;
        } catch (SQLException e) {
            return databaseFailure();
        }
    }

    private Long categoryId(String category) throws SQLException {
        if (category == null || category.isBlank()) return null;
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT category_id FROM category WHERE category_name = ?")) {
            ps.setString(1, category.trim());
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getLong("category_id") : null;
            }
        }
    }

    //UPDATED to allow users to have discgression of site category
    private long resolveSite(Long siteId, String siteName, String siteUrl, String category)
            throws SQLException {
        String name = siteName == null ? null : siteName.trim();
        String url = siteUrl == null ? "" : siteUrl.trim();
        Long currentCategory = null;

        if (siteId != null) {
            try (PreparedStatement ps = connection.prepareStatement(
                    "SELECT name, url, category_id FROM site WHERE site_id = ?")) {
                ps.setLong(1, siteId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) throw new SQLException("Unknown site");
                    name = rs.getString("name");
                    url = rs.getString("url");
                    long categoryId = rs.getLong("category_id");
                    currentCategory = rs.wasNull() ? null : categoryId;
                }
            }
        }

        if (name == null || name.isBlank()) throw new SQLException("Site name required");
        Long requestedCategory = categoryId(category);
        if (category != null && !category.isBlank() && requestedCategory == null) {
            throw new SQLException("Unknown category");
        }
        Long catId = requestedCategory != null ? requestedCategory : currentCategory;
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT site_id FROM site WHERE LOWER(name) = LOWER(?) AND "
                + (catId == null ? "category_id IS NULL" : "category_id = ?")
                + " ORDER BY site_id LIMIT 1")) {
            ps.setString(1, name);
            if (catId != null) ps.setLong(2, catId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) return rs.getLong("site_id");
            }
        }

        try (PreparedStatement ps = connection.prepareStatement(
                "INSERT INTO site (name, url, category_id) VALUES (?, ?, ?)",
                Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, name);
            ps.setString(2, url);
            if (catId == null) ps.setNull(3, java.sql.Types.INTEGER);
            else ps.setLong(3, catId);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                if (keys.next()) return keys.getLong(1);
            }
        }
        throw new SQLException("Could not create site");
    }

    /**
     * Find or create a site row for the same site in a different category.
     * The original/default site row is deliberately never modified.
     * UPDATED from inital functionality upon smoke testing to allow users to set site category at their own disgression
     */
    private long findOrCreateSiteVariant(long currentSiteId, String requestedSiteName,
                                         long catId) throws SQLException {
        String name;
        String url;
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT name, url FROM site WHERE site_id = ?")) {
            ps.setLong(1, currentSiteId);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) throw new SQLException("Unknown site");
                name = rs.getString("name");
                url = rs.getString("url");
            }
        }
        if (requestedSiteName != null && !requestedSiteName.isBlank()) {
            name = requestedSiteName.trim();
        }

        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT site_id FROM site WHERE LOWER(name) = LOWER(?) AND category_id = ? "
                + "ORDER BY site_id LIMIT 1")) {
            ps.setString(1, name);
            ps.setLong(2, catId);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) return rs.getLong("site_id");
            }
        }

        try (PreparedStatement ps = connection.prepareStatement(
                "INSERT INTO site (name, url, category_id) VALUES (?, ?, ?)",
                Statement.RETURN_GENERATED_KEYS)) {
            ps.setString(1, name);
            ps.setString(2, url == null ? "" : url);
            ps.setLong(3, catId);
            ps.executeUpdate();
            try (ResultSet keys = ps.getGeneratedKeys()) {
                if (keys.next()) return keys.getLong(1);
            }
        }
        throw new SQLException("Could not create site variant");
    }

    private long procedureAddCredential(long userId, long siteId, String username, String email,
                                        String encryptedPassword, String notes) throws SQLException {
        try (CallableStatement cs = connection.prepareCall(
                "{CALL add_credential(?, ?, ?, ?, ?, ?)}")) {
            cs.setLong(1, userId);
            cs.setLong(2, siteId);
            cs.setString(3, username == null ? "" : username);
            cs.setString(4, email);
            cs.setString(5, encryptedPassword);
            cs.setString(6, notes);
            boolean hasResults = cs.execute();
            while (true) {
                if (hasResults) {
                    try (ResultSet rs = cs.getResultSet()) {
                        if (rs != null && rs.next() && hasColumn(rs, "new_cred_id"))
                            return rs.getLong("new_cred_id");
                    }
                } else if (cs.getUpdateCount() == -1) break;
                hasResults = cs.getMoreResults();
            }
        }
        throw new SQLException("Add procedure returned no credential ID");
    }

    private static boolean hasColumn(ResultSet rs, String name) throws SQLException {
        ResultSetMetaData meta = rs.getMetaData();
        for (int i = 1; i <= meta.getColumnCount(); i++)
            if (name.equalsIgnoreCase(meta.getColumnLabel(i))) return true;
        return false;
    }

    public Map<String, Object> login(String username, String password) {
        if (username == null || password == null) return failure("Invalid username or password");
        String sql = "SELECT user_id, username, master_password_hash FROM `user` WHERE username = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, username.trim());
            long userId;
            String foundUsername;
            String hash;
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return failure("Invalid username or password");
                userId = rs.getLong("user_id");
                foundUsername = rs.getString("username");
                hash = rs.getString("master_password_hash");
            }
            boolean valid = bcryptMatches(password, hash);
            recordLogin(userId, valid);
            if (!valid) return failure("Invalid username or password");

            String sessionToken = tokens.issueSession(userId, hash);
            String expiresAt = Instant.now().plusSeconds(TokenService.SESSION_TTL_SECONDS).toString();

            Map<String, Object> out = success();
            out.put("user_id", userId);
            out.put("username", foundUsername);
            out.put("password_hash", hash);
            out.put("token", sessionToken);
            out.put("expires_at", expiresAt);
            return out;
        } catch (Exception e) {
            System.err.println("Login database operation failed: " + e); //debugging added at advisment of AI for testing
            e.printStackTrace(System.err);
            return databaseFailure();
        }
    }

    public Map<String, Object> register(String firstName, String lastName, String username,
                                        String email, String password,
                                        String securityQuestion, String securityAnswer) {
        if (username == null || username.isBlank() || password == null || password.isEmpty()
                || securityQuestion == null || securityQuestion.isBlank()
                || securityAnswer == null || securityAnswer.isBlank())
            return failure("Required registration fields are missing");
        try {
            String passwordHash = bcryptHash(password);
            String answerHash = bcryptHash(securityAnswer.trim().toLowerCase());
            try (CallableStatement cs = connection.prepareCall(
                    "{CALL register_user(?, ?, ?, ?, ?, ?, ?)}")) {
                cs.setString(1, firstName);
                cs.setString(2, lastName);
                cs.setString(3, username.trim());
                cs.setString(4, passwordHash);
                cs.setString(5, email);
                cs.setString(6, securityQuestion.trim());
                cs.setString(7, answerHash);
                boolean hasResults = cs.execute();
                while (true) {
                    if (hasResults) {
                        try (ResultSet rs = cs.getResultSet()) {
                            if (rs != null && rs.next()) {
                                Map<String, Object> out = success();
                                out.put("user_id", rs.getLong("new_user_id"));
                                out.put("password_hash", passwordHash);
                                return out;
                            }
                        }
                    } else if (cs.getUpdateCount() == -1) break;
                    hasResults = cs.getMoreResults();
                }
            }
            return failure("Registration did not return a user ID");
        } catch (Exception e) {
            return failure("Registration failed; username may already be in use");
        }
    }

    public Map<String, Object> fetchSecurityQuestions(String username, String email) {
        String sql = """
            SELECT msq.sq_id, sq.question
            FROM `user` u
            JOIN mastersecurityquestion msq ON msq.user_id = u.user_id
            JOIN securityquestion sq ON sq.sq_id = msq.sq_id
            WHERE u.username = ? AND u.email = ?
            """;
        try {
            List<Map<String, Object>> questions = queryRows(sql, Arrays.asList(username, email));
            Map<String, Object> out = success();
            out.put("questions", questions);
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> verifySecurityAnswers(String username, String email,
                                                     List<Map<String, Object>> answers) {
        if (answers == null || answers.isEmpty()) return failure("Security answers are required");
        String sql = """
            SELECT u.user_id, u.master_password_hash, msq.sq_id, msq.answer_hash
            FROM `user` u
            JOIN mastersecurityquestion msq ON msq.user_id = u.user_id
            WHERE u.username = ? AND u.email = ?
            """;
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, username);
            ps.setString(2, email);
            Map<Long, String> stored = new HashMap<>();
            long userId = -1;
            String oldPasswordHash = null;
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next()) {
                    userId = rs.getLong("user_id");
                    oldPasswordHash = rs.getString("master_password_hash");
                    stored.put(rs.getLong("sq_id"), rs.getString("answer_hash"));
                }
            }
            if (stored.isEmpty() || stored.size() != answers.size())
                return failure("Security answers did not match");
            for (Map<String, Object> answer : answers) {
                Object idValue = answer.get("sq_id");
                String plain = asString(answer.get("answer"));
                if (idValue == null || plain == null) return failure("Security answers did not match");
                String hash = stored.get(asLong(idValue));
                if (hash == null || !bcryptMatches(plain.trim().toLowerCase(), hash))
                    return failure("Security answers did not match");
            }

            String resetToken = tokens.issueReset(userId, oldPasswordHash);

            Map<String, Object> out = success();
            out.put("reset_token", resetToken);
            out.put("user_id", userId);
            out.put("old_password_hash", oldPasswordHash);
            return out;
        } catch (Exception e) { return databaseFailure(); }
    }

    // Password reset is intentionally split into preparePasswordReset +
    // confirmPasswordReset below. The browser re-encrypts its local master key
    // with the new hash before the DB hash is overwritten.

    public Map<String, Object> recordLogin(long userId, boolean successful) {
        try {
            update("INSERT INTO loginhistory (user_id, login_time, success) VALUES (?, CURRENT_TIMESTAMP(6), ?)",
                    userId, successful ? 1 : 0);
            return success();
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getLoginHistory(long userId, int limit) {
        int safeLimit = Math.min(Math.max(limit, 1), 100);
        String sql = "SELECT user_id, login_time, success FROM loginhistory WHERE user_id=? ORDER BY login_time DESC LIMIT ?";
        try {
            List<Map<String, Object>> history = queryRows(sql, List.of(userId, safeLimit));
            for (Map<String, Object> entry : history) {
                Object successValue = entry.get("success");
                entry.put("success", Boolean.TRUE.equals(successValue)
                        || (successValue instanceof Number number && number.intValue() == 1)
                        || "1".equals(asString(successValue)));
            }
            Map<String, Object> out = success();
            out.put("history", history);
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getAccountInfo(long userId) {
        try {
            List<Map<String, Object>> rows = queryRows(
                    "SELECT user_id, first_name, last_name, username, email FROM `user` WHERE user_id=?",
                    List.of(userId));
            if (rows.isEmpty()) return failure("Account not found");
            Map<String, Object> out = success();
            out.put("user", rows.get(0));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> updateAccount(long userId, String email, String firstName, String lastName) {
        try {
            int changed = update(
                    "UPDATE `user` SET email=?, first_name=?, last_name=? WHERE user_id=?",
                    email, firstName, lastName, userId);
            return changed == 1 ? success() : failure("Account not found or unchanged");
        } catch (SQLException e) { return databaseFailure(); }
    }

    // Password change is intentionally split into preparePasswordChange +
    // confirmPasswordChange below. The browser re-encrypts its local master key
    // before the DB hash is overwritten.

    public Map<String, Object> updateMasterSecurityAnswers(long userId, List<Map<String, Object>> answers) {
        if (answers == null || answers.isEmpty()) return failure("Security answers are required");
        try {
            return transaction(() -> {
                try (PreparedStatement ps = connection.prepareStatement(
                        "UPDATE mastersecurityquestion SET answer_hash=? WHERE user_id=? AND sq_id=?")) {
                    for (Map<String, Object> answer : answers) {
                        long sqId = asLong(answer.get("sq_id"));
                        String text = asString(answer.get("answer"));
                        if (text == null || text.isBlank()) throw new SQLException("Answer is required");
                        ps.setString(1, bcryptHash(text.trim().toLowerCase()));
                        ps.setLong(2, userId);
                        ps.setLong(3, sqId);
                        if (ps.executeUpdate() != 1) throw new SQLException("Question not owned by user");
                    }
                }
                return success();
            });
        } catch (Exception e) { return failure("Could not update security answers"); }
    }

    public Map<String, Object> getMasterSecurityQuestions(long userId) {
        String sql = """
            SELECT sq.sq_id, sq.question
            FROM mastersecurityquestion msq
            JOIN securityquestion sq ON sq.sq_id=msq.sq_id
            WHERE msq.user_id=? ORDER BY sq.sq_id
            """;
        try {
            Map<String, Object> out = success();
            out.put("questions", queryRows(sql, List.of(userId)));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getCredentials(long userId, Integer limit) {
        int safeLimit = limit == null ? 500 : Math.min(Math.max(limit, 1), 500);
        return credentialList(credentialSql() + " ORDER BY c.date_added DESC LIMIT ?", List.of(userId, safeLimit));
    }

    public Map<String, Object> searchCredentials(long userId, String search) {
        String term = "%" + (search == null ? "" : search.trim()) + "%";
        String sql = credentialSql() +
                " AND (s.name LIKE ? OR un.username LIKE ? OR un.email LIKE ?) ORDER BY c.date_added DESC";
        return credentialList(sql, List.of(userId, term, term, term));
    }

    public Map<String, Object> getCredentialsByCategory(long userId, long categoryId) {
        String sql = credentialSql() + " AND cat.category_id=? ORDER BY c.date_added DESC";
        return credentialList(sql, List.of(userId, categoryId));
    }

    public Map<String, Object> addCredential(long userId, Long siteId, String siteName, String siteUrl,
                                             String username, String email, String encryptedPassword,
                                             String category, String notes) {
        if (encryptedPassword == null || encryptedPassword.isBlank()) return failure("Encrypted password is required");
        try {
            long resolvedSite = resolveSite(siteId, siteName, siteUrl, category);
            long credentialId = procedureAddCredential(userId, resolvedSite, username, email,
                    encryptedPassword, notes);
            Map<String, Object> out = success();
            out.put("credential_id", credentialId);
            out.put("cred_id", credentialId);
            return out;
        } catch (SQLException e) { return failure("Could not add credential"); }
    }

    public Map<String, Object> addCredentialSecurityQuestion(long userId, long credId,
                                                             String question, String answerEncrypted) {
        if (question == null || question.isBlank() || answerEncrypted == null || answerEncrypted.isBlank())
            return failure("Question and encrypted answer are required");
        try {
            return transaction(() -> {
                try (PreparedStatement owner = connection.prepareStatement(
                        "SELECT cred_id FROM credential WHERE cred_id=? AND user_id=? FOR UPDATE")) {
                    owner.setLong(1, credId);
                    owner.setLong(2, userId);
                    try (ResultSet rs = owner.executeQuery()) {
                        if (!rs.next()) return failure("Credential not found");
                    }
                }
                Long sqId = null;
                String lookup = """
                    SELECT sq.sq_id FROM securityquestion sq
                    WHERE sq.question=?
                      AND NOT EXISTS (SELECT 1 FROM mastersecurityquestion msq WHERE msq.sq_id=sq.sq_id)
                    ORDER BY sq.sq_id LIMIT 1
                    """;
                try (PreparedStatement ps = connection.prepareStatement(lookup)) {
                    ps.setString(1, question.trim());
                    try (ResultSet rs = ps.executeQuery()) { if (rs.next()) sqId = rs.getLong(1); }
                }
                if (sqId == null) {
                    try (PreparedStatement ps = connection.prepareStatement(
                            "INSERT INTO securityquestion (question) VALUES (?)", Statement.RETURN_GENERATED_KEYS)) {
                        ps.setString(1, question.trim());
                        ps.executeUpdate();
                        try (ResultSet keys = ps.getGeneratedKeys()) {
                            if (!keys.next()) throw new SQLException("Question insert failed");
                            sqId = keys.getLong(1);
                        }
                    }
                }
                try (PreparedStatement ps = connection.prepareStatement(
                        "INSERT INTO credentialsecurityquestion (sq_id, cred_id, answer_encrypted) VALUES (?, ?, ?)")) {
                    ps.setLong(1, sqId);
                    ps.setLong(2, credId);
                    ps.setString(3, answerEncrypted);
                    ps.executeUpdate();
                }
                Map<String, Object> out = success();
                out.put("sq_id", sqId);
                return out;
            });
        } catch (Exception e) { return failure("Could not add security question; check subtype constraints"); }
    }

    public Map<String, Object> updateCredential(long userId, long credId, String siteName,
                                                String category, String username, String email,
                                                String notes, String encryptedPassword) {
        try {
            return transaction(() -> {
                long siteId;
                String currentSiteName;
                Long currentCategoryId = null;
                try (PreparedStatement ps = connection.prepareStatement("""
                        SELECT c.site_id, s.name AS site_name, s.category_id
                        FROM credential c JOIN site s ON s.site_id=c.site_id
                        WHERE c.cred_id=? AND c.user_id=? FOR UPDATE
                        """)) {
                    ps.setLong(1, credId);
                    ps.setLong(2, userId);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) return failure("Credential not found");
                        siteId = rs.getLong("site_id");
                        currentSiteName = rs.getString("site_name");
                        long catId = rs.getLong("category_id");
                        currentCategoryId = rs.wasNull() ? null : catId;
                    }
                }
                String requestedSiteName = siteName == null || siteName.isBlank()
                        ? currentSiteName : siteName.trim();
                boolean siteNameChanged = siteName != null && !siteName.isBlank()
                        && !requestedSiteName.equalsIgnoreCase(currentSiteName);
                if (siteNameChanged) {
                    Long selectedSite = null;
                    try (PreparedStatement ps = connection.prepareStatement(
                            "SELECT site_id FROM site WHERE LOWER(name)=LOWER(?) ORDER BY site_id LIMIT 1")) {
                        ps.setString(1, requestedSiteName);
                        try (ResultSet rs = ps.executeQuery()) { if (rs.next()) selectedSite = rs.getLong("site_id"); }
                    }
                    if (selectedSite == null) return failure("Choose an existing site; site URL is required to create one");
                    siteId = selectedSite;
                    update("UPDATE credential SET site_id=? WHERE cred_id=? AND user_id=?", siteId, credId, userId);
                }
                Long requestedCategory = categoryId(category); //Updated to allow for user to update credential category (had help from AI for expanded functionality)
                if (category != null && !category.isBlank() && requestedCategory == null) {
                    return failure("Unknown category");
                }
                boolean categoryChanged = category != null && !category.isBlank()
                        && requestedCategory != null
                        && (currentCategoryId == null || currentCategoryId.longValue() != requestedCategory.longValue());
                if (categoryChanged) {
                    siteId = findOrCreateSiteVariant(siteId, requestedSiteName, requestedCategory);
                    update("UPDATE credential SET site_id=? WHERE cred_id=? AND user_id=?", siteId, credId, userId);
                }
                if (username != null || email != null) {
                    String sql = """
                        UPDATE username un JOIN credential c ON c.username_id=un.username_id
                        SET un.username=COALESCE(?, un.username), un.email=COALESCE(?, un.email)
                        WHERE c.cred_id=? AND c.user_id=?
                        """;
                    update(sql, username, email, credId, userId);
                }
                if (notes != null) update("UPDATE credential SET notes=? WHERE cred_id=? AND user_id=?", notes, credId, userId);
                if (encryptedPassword != null) update(
                        "UPDATE credential SET encrypted_password=? WHERE cred_id=? AND user_id=?",
                        encryptedPassword, credId, userId);
                return success();
            });
        } catch (Exception e) { return databaseFailure(); }
    }

    public Map<String, Object> updateCredentialNotes(long userId, long credId, String notes) {
        try {
            return update("UPDATE credential SET notes=? WHERE cred_id=? AND user_id=?", notes, credId, userId) == 1
                    ? success() : failure("Credential not found or unchanged");
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> updateCredentialPassword(long userId, long credId, String encryptedPassword) {
        if (encryptedPassword == null || encryptedPassword.isBlank()) return failure("Encrypted password is required");
        try {
            return update("UPDATE credential SET encrypted_password=? WHERE cred_id=? AND user_id=?",
                    encryptedPassword, credId, userId) == 1 ? success() : failure("Credential not found or unchanged");
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> updateCredentialUsername(long userId, long credId,
                                                        String username, String email) {
        String sql = """
            UPDATE username un JOIN credential c ON c.username_id=un.username_id
            SET un.username=?, un.email=? WHERE c.cred_id=? AND c.user_id=?
            """;
        try {
            return update(sql, username, email, credId, userId) == 1
                    ? success() : failure("Credential not found or unchanged");
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> deleteCredential(long userId, long credId) {
        try (CallableStatement cs = connection.prepareCall("{CALL delete_credential(?, ?)}")) {
            cs.setLong(1, userId);
            cs.setLong(2, credId);
            cs.execute();
            return success();
        } catch (SQLException e) { return failure("Credential not found or could not be deleted"); }
    }

    public Map<String, Object> getPasswordHistory(long userId, long credId) {
        String sql = """
            SELECT ph.cred_id, s.name AS site_name, ph.date_changed, ph.old_encrypted_password
            FROM passwordhistory ph
            JOIN credential c ON c.cred_id=ph.cred_id
            JOIN site s ON s.site_id=c.site_id
            WHERE c.user_id=? AND c.cred_id=?
            ORDER BY ph.date_changed DESC
            """;
        try {
            Map<String, Object> out = success();
            out.put("history", queryRows(sql, List.of(userId, credId)));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getCredentialSecurityQuestions(long userId, long credId) {
        String sql = """
            SELECT csq.sq_id, s.name AS site_name, sq.question, csq.answer_encrypted
            FROM credentialsecurityquestion csq
            JOIN securityquestion sq ON sq.sq_id=csq.sq_id
            JOIN credential c ON c.cred_id=csq.cred_id
            JOIN site s ON s.site_id=c.site_id
            WHERE c.user_id=? AND c.cred_id=?
            """;
        try {
            Map<String, Object> out = success();
            out.put("questions", queryRows(sql, List.of(userId, credId)));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getCategories() {
        try {
            Map<String, Object> out = success();
            out.put("categories", queryRows(
                    "SELECT category_id, category_name FROM category ORDER BY category_name", List.of()));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> getSites() {
        String sql = """
            SELECT s.site_id, s.name AS site_name, s.url, s.category_id, cat.category_name
            FROM site s LEFT JOIN category cat ON cat.category_id=s.category_id
            """;
        try {
            // A site can have several category variants. Keep the original/default
            // row (lowest site_id) for the site picker while leaving every variant
            // in `site`; per-credential `site_id` retains its chosen category.
            java.util.List<Map<String, Object>> rows = queryRows(sql + " ORDER BY s.name, s.site_id", List.of());
            java.util.Map<String, Map<String, Object>> uniqueSites = new java.util.LinkedHashMap<>();
            for (Map<String, Object> row : rows) {
                String name = String.valueOf(row.getOrDefault("site_name", ""));
                uniqueSites.putIfAbsent(name.toLowerCase(java.util.Locale.ROOT), row);
            }
            Map<String, Object> out = success();
            out.put("sites", new java.util.ArrayList<>(uniqueSites.values()));
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> exportCredentials(long userId) {
        String userSql = "SELECT user_id, username, email FROM `user` WHERE user_id=?";
        try {
            List<Map<String, Object>> users = queryRows(userSql, List.of(userId));
            if (users.isEmpty()) return failure("Account not found");
            Map<String, Object> listed = credentialList(credentialSql() + " ORDER BY c.date_added DESC", List.of(userId));
            if (!Boolean.TRUE.equals(listed.get("success"))) return listed;
            Map<String, Object> export = new LinkedHashMap<>();
            export.put("app", "SecureVault");
            export.put("exported_at", Instant.now().toString());
            export.put("user", users.get(0));
            export.put("credentials", listed.get("credentials"));
            Map<String, Object> out = success();
            out.put("exportData", export);
            return out;
        } catch (SQLException e) { return databaseFailure(); }
    }

    public Map<String, Object> importCredentials(long userId, List<Map<String, Object>> importData) {
        if (importData == null) return failure("Import data is required");
        int imported = 0;
        for (Map<String, Object> item : importData) {
            String encrypted = asString(item.get("encrypted_password"));
            if (encrypted == null || encrypted.isBlank())
                return failure("Each imported row must contain encrypted_password");
            String siteName = asString(item.get("site_name"));
            String siteUrl = asString(item.get("site_url"));
            if (siteUrl == null) siteUrl = asString(item.get("url"));
            String category = asString(item.get("category"));
            if (category == null) category = asString(item.get("category_name"));
            String username = asString(item.get("username"));
            String email = asString(item.get("email"));
            String notes = asString(item.get("notes"));
            Map<String, Object> added = addCredential(userId, null, siteName, siteUrl,
                    username, email, encrypted, category, notes);
            if (!Boolean.TRUE.equals(added.get("success")))
                return failure("Import stopped after " + imported + " row(s)");
            imported++;
        }
        Map<String, Object> out = success();
        out.put("importedCount", imported);
        return out;
    }

    public Map<String, Object> verifyPassword(String username, String password) {
        if (username == null || password == null) return failure("Invalid username or password");
        String sql = "SELECT user_id, master_password_hash FROM `user` WHERE username = ?";
        try (PreparedStatement ps = connection.prepareStatement(sql)) {
            ps.setString(1, username.trim());
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return failure("Invalid username or password");
                String hash = rs.getString("master_password_hash");
                if (!bcryptMatches(password, hash)) return failure("Invalid username or password");
                Map<String, Object> out = success();
                out.put("user_id", rs.getLong("user_id"));
                out.put("password_hash", hash);
                return out;
            }
        } catch (Exception e) {
            return databaseFailure();
        }
    }

    public Map<String, Object> preparePasswordReset(String resetToken, String newPassword) {
        if (resetToken == null || resetToken.isBlank()) return failure("Reset token is required");
        if (newPassword == null || newPassword.isEmpty()) return failure("New password is required");
        try {
            return transaction(() -> {
                long userId = tokens.readUserId(resetToken).orElse(-1L);
                if (userId <= 0) return failure("Reset token is invalid or expired");

                String oldHash;
                try (PreparedStatement ps = connection.prepareStatement(
                        "SELECT master_password_hash FROM `user` WHERE user_id=? FOR UPDATE")) {
                    ps.setLong(1, userId);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) return failure("Account not found");
                        oldHash = rs.getString("master_password_hash");
                    }
                }

                if (tokens.validateReset(resetToken, oldHash).isEmpty())
                    return failure("Reset token is invalid or expired");

                String newHash = bcryptHash(newPassword);
                String confirmToken = tokens.issueResetCommit(userId, oldHash, newHash);

                Map<String, Object> out = success();
                out.put("old_password_hash", oldHash);
                out.put("new_password_hash", newHash);
                out.put("reset_token", confirmToken);
                return out;
            });
        } catch (Exception e) {
            return databaseFailure();
        }
    }

    public Map<String, Object> confirmPasswordReset(String resetToken) {
        if (resetToken == null || resetToken.isBlank()) return failure("Reset token is required");
        try {
            return transaction(() -> {
                long userId = tokens.readUserId(resetToken).orElse(-1L);
                if (userId <= 0) return failure("Reset token is invalid or expired");

                String oldHash;
                try (PreparedStatement ps = connection.prepareStatement(
                        "SELECT master_password_hash FROM `user` WHERE user_id=? FOR UPDATE")) {
                    ps.setLong(1, userId);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) return failure("Account not found");
                        oldHash = rs.getString("master_password_hash");
                    }
                }

                TokenService.TokenData data = tokens.validateResetCommit(resetToken, oldHash).orElse(null);
                if (data == null || data.newPasswordHash() == null)
                    return failure("Reset token is invalid or expired");

                if (update("UPDATE `user` SET master_password_hash=? WHERE user_id=?",
                        data.newPasswordHash(), userId) != 1)
                    return failure("Account not found");
                return success();
            });
        } catch (Exception e) {
            return databaseFailure();
        }
    }

    public Map<String, Object> preparePasswordChange(long userId, String currentPassword, String newPassword) {
        if (currentPassword == null || newPassword == null || newPassword.isEmpty())
            return failure("Current and new passwords are required");
        try {
            return transaction(() -> {
                String oldHash;
                try (PreparedStatement ps = connection.prepareStatement(
                        "SELECT master_password_hash FROM `user` WHERE user_id=? FOR UPDATE")) {
                    ps.setLong(1, userId);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) return failure("Account not found");
                        oldHash = rs.getString("master_password_hash");
                    }
                }
                if (!bcryptMatches(currentPassword, oldHash)) return failure("Current password is incorrect");

                String newHash = bcryptHash(newPassword);
                String changeToken = tokens.issueChangeCommit(userId, oldHash, newHash);

                Map<String, Object> out = success();
                out.put("old_password_hash", oldHash);
                out.put("new_password_hash", newHash);
                out.put("change_token", changeToken);
                return out;
            });
        } catch (Exception e) {
            return databaseFailure();
        }
    }

    public Map<String, Object> confirmPasswordChange(long userId, String changeToken) {
        if (changeToken == null || changeToken.isBlank()) return failure("Change token is required");
        try {
            return transaction(() -> {
                String oldHash;
                try (PreparedStatement ps = connection.prepareStatement(
                        "SELECT master_password_hash FROM `user` WHERE user_id=? FOR UPDATE")) {
                    ps.setLong(1, userId);
                    try (ResultSet rs = ps.executeQuery()) {
                        if (!rs.next()) return failure("Account not found");
                        oldHash = rs.getString("master_password_hash");
                    }
                }

                TokenService.TokenData data = tokens.validateChangeCommit(changeToken, oldHash).orElse(null);
                if (data == null || data.userId() != userId || data.newPasswordHash() == null)
                    return failure("Change token is invalid or expired");

                String newHash = data.newPasswordHash();
                if (update("UPDATE `user` SET master_password_hash=? WHERE user_id=?", newHash, userId) != 1)
                    return failure("Account not found");

                Map<String, Object> out = success();
                out.put("token", tokens.issueSession(userId, newHash));
                out.put("expires_at", Instant.now().plusSeconds(TokenService.SESSION_TTL_SECONDS).toString());
                return out;
            });
        } catch (Exception e) {
            return databaseFailure();
        }
    }

    /** Validate a stateless session token against the user's current password hash. */
    public Map<String, Object> validateSessionToken(String sessionToken) {
        if (sessionToken == null || sessionToken.isBlank()) return failure("Session token is invalid");
        long userId = tokens.readUserId(sessionToken).orElse(-1L);
        if (userId <= 0) return failure("Session token is invalid");
        try (PreparedStatement ps = connection.prepareStatement(
                "SELECT user_id, username, master_password_hash FROM `user` WHERE user_id=?")) {
            ps.setLong(1, userId);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next()) return failure("Session token is invalid");
                String currentHash = rs.getString("master_password_hash");
                TokenService.TokenData data = tokens.validateSession(sessionToken, currentHash).orElse(null);
                if (data == null || data.userId() != userId) return failure("Session token is invalid");
                Map<String, Object> out = success();
                out.put("user_id", userId);
                out.put("username", rs.getString("username"));
                out.put("expires_at", data.expiresAt().toString());
                return out;
            }
        } catch (Exception e) {
            return failure("Session token is invalid");
        }
    }
}
