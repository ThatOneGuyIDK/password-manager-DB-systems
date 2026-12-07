package api;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.*;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;


@RestController
public class ApiController {

    @GetMapping("/health")
    public Map<String, Object> health() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", true);
        out.put("status", "ok");
        return out;
    }

    // ==================== Auth ====================

    @PostMapping("/auth/register")
    public Map<String, Object> register(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.register(
                string(in, "first_name", "firstName"),
                string(in, "last_name", "lastName"),
                string(in, "username"),
                string(in, "email"),
                string(in, "password"),
                string(in, "security_question", "securityQuestion"),
                string(in, "security_answer", "securityAnswer")));
    }

    @PostMapping("/auth/login")
    public Map<String, Object> login(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.login(string(in, "username"), string(in, "password")));
    }

    @PostMapping("/auth/verify-password")
    public Map<String, Object> verifyPassword(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.verifyPassword(string(in, "username"), string(in, "password")));
    }

    @PostMapping("/auth/fetch-security-questions")
    public Map<String, Object> fetchSecurityQuestions(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.fetchSecurityQuestions(string(in, "username"), string(in, "email")));
    }

    @PostMapping("/auth/verify-security-answers")
    public Map<String, Object> verifySecurityAnswers(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.verifySecurityAnswers(
                string(in, "username"),
                string(in, "email"),
                answers(in, "answers")));
    }

    @PostMapping("/auth/prepare-password-reset")
    public Map<String, Object> preparePasswordReset(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.preparePasswordReset(
                string(in, "reset_token", "resetToken"),
                string(in, "new_password", "newPassword")));
    }

    @PostMapping("/auth/confirm-password-reset")
    public Map<String, Object> confirmPasswordReset(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> in = safe(body);
        return call(db -> db.confirmPasswordReset(string(in, "reset_token", "resetToken")));
    }

    @PostMapping("/auth/prepare-password-change")
    public Map<String, Object> preparePasswordChange(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        return call(db -> db.preparePasswordChange(
                user.get().userId(),
                string(in, "current_password", "currentPassword"),
                string(in, "new_password", "newPassword")));
    }

    @PostMapping("/auth/confirm-password-change")
    public Map<String, Object> confirmPasswordChange(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        return call(db -> db.confirmPasswordChange(
                user.get().userId(),
                string(in, "change_token", "changeToken", "reset_token")));
    }

    // ==================== Credentials ====================

    @GetMapping("/credentials")
    public Map<String, Object> getCredentials(
            @RequestParam(required = false) Integer limit,
            @RequestParam(required = false) String search,
            @RequestParam(required = false, name = "category_id") Long categoryId,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(db -> {
            if (categoryId != null) return db.getCredentialsByCategory(user.get().userId(), categoryId);
            if (search != null && !search.isBlank()) return db.searchCredentials(user.get().userId(), search);
            return db.getCredentials(user.get().userId(), limit);
        });
    }

    @PostMapping("/credentials")
    public Map<String, Object> postCredentials(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);

        if (in.containsKey("encrypted_password") || in.containsKey("site_name")) {
            return addCredential(in, user.get().userId());
        }

        Long categoryId = longOrNull(in.get("category_id"), in.get("categoryId"));
        String search = string(in, "search");
        Integer limit = intOrNull(in.get("limit"), 500);
        return call(db -> {
            if (categoryId != null) return db.getCredentialsByCategory(user.get().userId(), categoryId);
            if (search != null && !search.isBlank()) return db.searchCredentials(user.get().userId(), search);
            return db.getCredentials(user.get().userId(), limit);
        });
    }

    @PostMapping("/credentials/category")
    public Map<String, Object> getCredentialsByCategory(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long categoryId = longValue(in.get("category_id"), in.get("categoryId"), 0L);
        return call(db -> db.getCredentialsByCategory(user.get().userId(), categoryId));
    }

    @PutMapping("/credentials")
    public Map<String, Object> updateCredential(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        if (credId <= 0) return failure("credential_id is required");

        return call(db -> db.updateCredential(
                user.get().userId(),
                credId,
                string(in, "site_name", "siteName"),
                string(in, "category"),
                string(in, "username"),
                string(in, "email"),
                string(in, "notes"),
                string(in, "encrypted_password", "encryptedPassword")));
    }

    @PutMapping("/credentials/notes")
    public Map<String, Object> updateCredentialNotes(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        return call(db -> db.updateCredentialNotes(user.get().userId(), credId, string(in, "notes")));
    }

    @PutMapping("/credentials/password")
    public Map<String, Object> updateCredentialPassword(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        return call(db -> db.updateCredentialPassword(
                user.get().userId(), credId, string(in, "encrypted_password", "encryptedPassword")));
    }

    @PutMapping("/credentials/username")
    public Map<String, Object> updateCredentialUsername(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        return call(db -> db.updateCredentialUsername(
                user.get().userId(), credId, string(in, "username"), string(in, "email")));
    }

    @DeleteMapping("/credentials/{credId}")
    public Map<String, Object> deleteCredential(@PathVariable long credId, HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(db -> db.deleteCredential(user.get().userId(), credId));
    }

    @GetMapping("/credentials/history")
    public Map<String, Object> getPasswordHistory(
            @RequestParam(required = false, name = "credential_id") Long credentialId,
            @RequestParam(required = false, name = "cred_id") Long credId,
            HttpServletRequest request) {
        return passwordHistory(credentialId != null ? credentialId : credId, request);
    }

    @PostMapping("/credentials/history")
    public Map<String, Object> getPasswordHistoryPost(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Map<String, Object> in = safe(body);
        Long id = longOrNull(in.get("credential_id"), in.get("cred_id"), in.get("credId"));
        return passwordHistory(id, request);
    }

    @PostMapping("/credentials/questions")
    public Map<String, Object> credentialQuestions(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        if (credId <= 0) return failure("credential_id is required");

        String question = string(in, "question");
        String encryptedAnswer = string(in, "encrypted_answer", "answer_encrypted", "encryptedAnswer");
        if (question != null && !question.isBlank() && encryptedAnswer != null && !encryptedAnswer.isBlank()) {
            return call(db -> db.addCredentialSecurityQuestion(user.get().userId(), credId, question, encryptedAnswer));
        }

        return call(db -> db.getCredentialSecurityQuestions(user.get().userId(), credId));
    }

    @PostMapping("/credentials/questions/add")
    public Map<String, Object> addCredentialSecurityQuestion(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        long credId = longValue(in.get("credential_id"), in.get("cred_id"), in.get("credId"), 0L);
        return call(db -> db.addCredentialSecurityQuestion(
                user.get().userId(),
                credId,
                string(in, "question"),
                string(in, "encrypted_answer", "answer_encrypted", "encryptedAnswer")));
    }

    @PostMapping("/credentials/export")
    public Map<String, Object> exportCredentials(HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(db -> db.exportCredentials(user.get().userId()));
    }

    @PostMapping("/credentials/import")
    public Map<String, Object> importCredentials(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        List<Map<String, Object>> importData = mapList(in, "importData", "import_data");
        return call(db -> db.importCredentials(user.get().userId(), importData));
    }

    // ==================== Account ====================

    @PostMapping("/account/info")
    public Map<String, Object> getAccountInfo(HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(db -> db.getAccountInfo(user.get().userId()));
    }

    @PutMapping("/account")
    public Map<String, Object> updateAccount(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        return call(db -> db.updateAccount(
                user.get().userId(),
                string(in, "email"),
                string(in, "first_name", "firstName"),
                string(in, "last_name", "lastName")));
    }

    @PostMapping("/account/security-questions")
    public Map<String, Object> getMasterSecurityQuestions(HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(db -> db.getMasterSecurityQuestions(user.get().userId()));
    }

    @PutMapping("/account/security-questions")
    public Map<String, Object> updateMasterSecurityAnswers(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        return call(db -> db.updateMasterSecurityAnswers(user.get().userId(), answers(in, "answers")));
    }

    @PostMapping("/account/login-history")
    public Map<String, Object> getLoginHistory(
            @RequestBody(required = false) Map<String, Object> body,
            HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        Map<String, Object> in = safe(body);
        int limit = intOrNull(in.get("limit"), 10);
        return call(db -> db.getLoginHistory(user.get().userId(), limit));
    }

    // ==================== Lookups ====================

    @GetMapping("/categories")
    public Map<String, Object> getCategories(HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(DBFunctionality::getCategories);
    }

    @GetMapping("/sites")
    public Map<String, Object> getSites(HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        return call(DBFunctionality::getSites);
    }

    // ==================== Helpers ====================

    private Map<String, Object> addCredential(Map<String, Object> in, long userId) {
        Long siteId = longOrNull(in.get("site_id"), in.get("siteId"));
        String siteName = string(in, "site_name", "siteName");
        String siteUrl = string(in, "site_url", "siteUrl", "url");
        String username = string(in, "username");
        String email = string(in, "email");
        String encryptedPassword = string(in, "encrypted_password", "encryptedPassword");
        String category = string(in, "category");
        String notes = string(in, "notes");

        Map<String, Object> result = call(db -> db.addCredential(
                userId, siteId, siteName, siteUrl, username, email, encryptedPassword, category, notes));
        if (!Boolean.TRUE.equals(result.get("success"))) return result;

        String securityQuestion = string(in, "security_question", "securityQuestion");
        String encryptedAnswer = string(in, "encrypted_answer", "answer_encrypted", "encryptedAnswer");
        if (securityQuestion != null && !securityQuestion.isBlank()
                && encryptedAnswer != null && !encryptedAnswer.isBlank()) {
            long credId = longValue(result.get("credential_id"), result.get("cred_id"), 0L);
            Map<String, Object> securityResult = call(db -> db.addCredentialSecurityQuestion(
                    userId, credId, securityQuestion, encryptedAnswer));
            Map<String, Object> combined = new LinkedHashMap<>(result);
            if (!Boolean.TRUE.equals(securityResult.get("success"))) {
                combined.put("success", false);
                combined.put("error", securityResult.getOrDefault("error", "Could not add security question"));
            } else if (securityResult.get("sq_id") != null) {
                combined.put("sq_id", securityResult.get("sq_id"));
            }
            return combined;
        }

        return result;
    }

    private Map<String, Object> passwordHistory(Long credId, HttpServletRequest request) {
        Optional<AuthenticatedUser> user = authenticatedUser(request);
        if (user.isEmpty()) return unauthorized();
        if (credId == null || credId <= 0) return failure("credential_id is required");
        return call(db -> db.getPasswordHistory(user.get().userId(), credId));
    }

    /** Validate a stateless session token against the user's current password hash. 
     * AI assisted token function
    */
    public Map<String, Object> validateSessionToken(String sessionToken) {
        if (sessionToken == null || sessionToken.isBlank()) return failure("Session token is invalid");
        try {
            TokenService tokens = TokenService.fromEnvironment();
            long userId = tokens.readUserId(sessionToken).orElse(-1L);
            if (userId <= 0) return failure("Session token is invalid");
            try (Connection connection = DBConnection.open();
                 PreparedStatement ps = connection.prepareStatement(
                         "SELECT user_id, username, master_password_hash FROM `user` WHERE user_id=?")) {
                ps.setLong(1, userId);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next()) return failure("Session token is invalid");
                    String currentHash = rs.getString("master_password_hash");
                    TokenService.TokenData data = tokens.validateSession(sessionToken, currentHash).orElse(null);
                    if (data == null || data.userId() != userId) return failure("Session token is invalid");
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("success", true);
                    out.put("user_id", userId);
                    out.put("username", rs.getString("username"));
                    out.put("expires_at", data.expiresAt().toString());
                    return out;
                }
            }
        } catch (Exception e) {
            return failure("Session token is invalid");
        }
    }

    private Optional<AuthenticatedUser> authenticatedUser(HttpServletRequest request) {
        String authorization = request.getHeader("Authorization");
        if (authorization == null || !authorization.startsWith("Bearer ")) return Optional.empty();
        String token = authorization.substring("Bearer ".length()).trim();
        if (token.isBlank()) return Optional.empty();

        try {
            Map<String, Object> result = validateSessionToken(token);
            if (!Boolean.TRUE.equals(result.get("success"))) return Optional.empty();
            long userId = longValue(result.get("user_id"), 0L);
            if (userId <= 0) return Optional.empty();
            String username = result.get("username") == null ? null : String.valueOf(result.get("username"));
            return Optional.of(new AuthenticatedUser(userId, username));
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    private Map<String, Object> call(DbCall call) {
        try (Connection connection = DBConnection.open()) {
            return call.apply(new DBFunctionality(connection));
        } catch (Exception e) {
            System.err.println("API database operation failed: " + e);
            e.printStackTrace(System.err);
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("success", false);
            out.put("error", "Database operation failed");
            return out;
        }
    }

    private static Map<String, Object> safe(Map<String, Object> body) {
        return body == null ? Map.of() : body;
    }

    private static String string(Map<String, Object> in, String... names) {
        for (String name : names) {
            Object value = in.get(name);
            if (value != null) {
                return String.valueOf(value);
            }
        }
        return null;
    }

    private static Integer intOrNull(Object value, int defaultValue) {
        Long parsed = longOrNull(value);
        return parsed == null ? defaultValue : parsed.intValue();
    }

    private static Integer intOrNull(Object value, Integer defaultValue) {
        Long parsed = longOrNull(value);
        return parsed == null ? defaultValue : parsed.intValue();
    }

    private static Long longOrNull(Object... values) {
        for (Object value : values) {
            if (value == null) continue;
            if (value instanceof Number number) return number.longValue();
            String s = String.valueOf(value).trim();
            if (s.isEmpty()) continue;
            try { return Long.parseLong(s); } catch (NumberFormatException ignored) { }
        }
        return null;
    }

    private static long longValue(Object first, Object second, long defaultValue) {
        Long parsed = longOrNull(first, second);
        return parsed == null ? defaultValue : parsed;
    }

    private static long longValue(Object first, Object second, Object third, long defaultValue) {
        Long parsed = longOrNull(first, second, third);
        return parsed == null ? defaultValue : parsed;
    }

    private static long longValue(Object value, long defaultValue) {
        Long parsed = longOrNull(value);
        return parsed == null ? defaultValue : parsed;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> answers(Map<String, Object> in, String name) {
        Object value = in.get(name);
        if (!(value instanceof List<?> list)) return List.of();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object item : list) {
            if (item instanceof Map<?, ?> map) {
                out.add((Map<String, Object>) map);
            }
        }
        return out;
    }

    @SuppressWarnings("unchecked")
    private static List<Map<String, Object>> mapList(Map<String, Object> in, String... names) {
        for (String name : names) {
            Object value = in.get(name);
            if (value instanceof List<?> list) {
                List<Map<String, Object>> out = new ArrayList<>();
                for (Object item : list) {
                    if (item instanceof Map<?, ?> map) out.add((Map<String, Object>) map);
                }
                return out;
            }
        }
        return List.of();
    }

    private static Map<String, Object> unauthorized() {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", false);
        out.put("error", "Authentication required");
        return out;
    }

    private static Map<String, Object> failure(String error) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("success", false);
        out.put("error", error);
        return out;
    }

    @FunctionalInterface
    private interface DbCall {
        Map<String, Object> apply(DBFunctionality db) throws SQLException;
    }

    private record AuthenticatedUser(long userId, String username) { }
}
