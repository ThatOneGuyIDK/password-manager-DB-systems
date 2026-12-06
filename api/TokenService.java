package api;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;

/** Stateless, HMAC-signed tokens. No token tables are required. */
public final class TokenService {
    public static final long SESSION_TTL_SECONDS = 30L * 60L;
    public static final long RESET_TTL_SECONDS = 10L * 60L;
    public static final long CHANGE_TTL_SECONDS = 10L * 60L;

    private static final String PURPOSE_SESSION = "session";
    private static final String PURPOSE_RESET = "reset";
    private static final String PURPOSE_RESET_COMMIT = "reset_commit";
    private static final String PURPOSE_CHANGE_COMMIT = "change_commit";
    private static final Base64.Encoder URL_ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder URL_DECODER = Base64.getUrlDecoder();

    private final byte[] secret;

    public TokenService(String secret) {
        if (secret == null || secret.isBlank()) {
            throw new IllegalArgumentException("TOKEN_SECRET must not be blank");
        }
        this.secret = secret.getBytes(StandardCharsets.UTF_8);
    }

    public static TokenService fromEnvironment() {
        return new TokenService(System.getenv("TOKEN_SECRET"));
    }

    public String issueSession(long userId, String currentPasswordHash) {
        return issue(PURPOSE_SESSION, userId, SESSION_TTL_SECONDS, null, currentPasswordHash);
    }

    public String issueReset(long userId, String currentPasswordHash) {
        return issue(PURPOSE_RESET, userId, RESET_TTL_SECONDS, null, currentPasswordHash);
    }

    public String issueResetCommit(long userId, String oldPasswordHash, String newPasswordHash) {
        return issue(PURPOSE_RESET_COMMIT, userId, RESET_TTL_SECONDS, newPasswordHash, oldPasswordHash);
    }

    public String issueChangeCommit(long userId, String oldPasswordHash, String newPasswordHash) {
        return issue(PURPOSE_CHANGE_COMMIT, userId, CHANGE_TTL_SECONDS, newPasswordHash, oldPasswordHash);
    }

    public Optional<TokenData> validateSession(String token, String currentPasswordHash) {
        return validate(token, PURPOSE_SESSION, currentPasswordHash);
    }

    public Optional<TokenData> validateReset(String token, String currentPasswordHash) {
        return validate(token, PURPOSE_RESET, currentPasswordHash);
    }

    public Optional<TokenData> validateResetCommit(String token, String currentPasswordHash) {
        return validate(token, PURPOSE_RESET_COMMIT, currentPasswordHash);
    }

    public Optional<TokenData> validateChangeCommit(String token, String currentPasswordHash) {
        return validate(token, PURPOSE_CHANGE_COMMIT, currentPasswordHash);
    }

    public Optional<Long> readUserId(String token) {
        try {
            if (token == null || token.isBlank()) return Optional.empty();
            String[] parts = token.split("\\.", 2);
            if (parts.length != 2) return Optional.empty();
            String payload = new String(URL_DECODER.decode(parts[0]), StandardCharsets.UTF_8);
            String[] fields = payload.split("\\|", 5);
            if (fields.length < 3 || !"v1".equals(fields[0])) return Optional.empty();
            long userId = Long.parseLong(fields[2]);
            if (userId <= 0) return Optional.empty();
            return Optional.of(userId);
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    public record TokenData(long userId, Instant expiresAt, String newPasswordHash) { }

    private String issue(String purpose, long userId, long ttlSeconds, String extra, String currentPasswordHash) {
        Instant expiresAt = Instant.now().plusSeconds(ttlSeconds);
        String safeExtra = extra == null ? "" : extra;
        String payload = String.join("|",
                "v1",
                purpose,
                Long.toString(userId),
                Long.toString(expiresAt.getEpochSecond()),
                safeExtra);
        String encodedPayload = URL_ENCODER.encodeToString(payload.getBytes(StandardCharsets.UTF_8));
        String signature = sign(encodedPayload, currentPasswordHash);
        return encodedPayload + "." + signature;
    }

    private Optional<TokenData> validate(String token, String expectedPurpose, String currentPasswordHash) {
        try {
            if (token == null || token.isBlank()) return Optional.empty();
            String[] parts = token.split("\\.", 2);
            if (parts.length != 2) return Optional.empty();

            String encodedPayload = parts[0];
            byte[] providedSignature = URL_DECODER.decode(parts[1]);
            byte[] expectedSignature = Base64.getUrlDecoder().decode(sign(encodedPayload, currentPasswordHash));
            if (!MessageDigest.isEqual(providedSignature, expectedSignature)) return Optional.empty();

            String payload = new String(URL_DECODER.decode(encodedPayload), StandardCharsets.UTF_8);
            String[] fields = payload.split("\\|", 5);
            if (fields.length < 4) return Optional.empty();
            if (!"v1".equals(fields[0]) || !expectedPurpose.equals(fields[1])) return Optional.empty();

            long userId = Long.parseLong(fields[2]);
            long expiresAtEpoch = Long.parseLong(fields[3]);
            Instant expiresAt = Instant.ofEpochSecond(expiresAtEpoch);
            if (!Instant.now().isBefore(expiresAt)) return Optional.empty();

            String newPasswordHash = fields.length >= 5 && !fields[4].isEmpty() ? fields[4] : null;
            return Optional.of(new TokenData(userId, expiresAt, newPasswordHash));
        } catch (Exception e) {
            return Optional.empty();
        }
    }

    private String sign(String encodedPayload, String currentPasswordHash) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            byte[] keyMaterial = (new String(secret, StandardCharsets.UTF_8)
                    + "|" + (currentPasswordHash == null ? "" : currentPasswordHash))
                    .getBytes(StandardCharsets.UTF_8);
            mac.init(new SecretKeySpec(keyMaterial, "HmacSHA256"));
            return URL_ENCODER.encodeToString(mac.doFinal(encodedPayload.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new IllegalStateException("Could not sign token", e);
        }
    }
}
