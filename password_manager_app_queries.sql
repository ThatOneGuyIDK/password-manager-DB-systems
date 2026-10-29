-- Password Manager: Milestone 2 app queries and tests
-- Reconstructed from the queries tested in phpMyAdmin during this conversation.
-- Import the full database export first. Run each numbered block separately.
-- This file documents tests; do not import/run the whole file as a setup script.
-- Queries 16-19 intentionally fail with error 1644.
-- Queries 12 and 14 commit inserts. Their generated IDs change on each run.
-- Queries 13 and 15 show HISTORICAL cleanup IDs: replace these with the IDs
-- returned by your own test run before executing those cleanup blocks.
-- Placeholder passwords/answers/hashes are demonstration values only.
-- Production app queries must bind parameters and obtain user_id from the
-- authenticated session. Backend code verifies password/answer hashes.
-- Test blocks ending in ROLLBACK do not save changes; app writes must commit.

USE password_manager;

-- 1. Display a user's saved credentials with site and category information.
SELECT c.cred_id, s.name AS site_name, s.url, cat.category_name,
       un.username, un.email, c.encrypted_password, c.notes, c.date_added
FROM credential AS c
JOIN site AS s ON c.site_id = s.site_id
JOIN username AS un ON c.username_id = un.username_id
LEFT JOIN category AS cat ON s.category_id = cat.category_id
WHERE c.user_id = 1
ORDER BY s.name, c.cred_id;

-- 2. Retrieve a user's account for login verification.
SELECT user_id, username, master_password_hash
FROM `user`
WHERE username = 'maya_patel';

-- 3. Search a user's credentials by site name or username.
SELECT c.cred_id, s.name AS site_name, s.url, un.username, un.email, c.notes
FROM credential AS c
JOIN site AS s ON c.site_id = s.site_id
JOIN username AS un ON c.username_id = un.username_id
WHERE c.user_id = 1
  AND (s.name LIKE '%gmail%' OR un.username LIKE '%gmail%')
ORDER BY s.name, c.cred_id;

-- 4. Filter a user's saved credentials by category.
SELECT c.cred_id, s.name AS site_name, cat.category_name,
       un.username, un.email, c.notes
FROM credential AS c
JOIN site AS s ON c.site_id = s.site_id
JOIN category AS cat ON s.category_id = cat.category_id
JOIN username AS un ON c.username_id = un.username_id
WHERE c.user_id = 1 AND cat.category_id = 2
ORDER BY s.name, c.cred_id;

-- 5. Update the notes for a credential owned by the user.
START TRANSACTION;
UPDATE credential
SET notes = 'Updated primary email account notes'
WHERE cred_id = 1 AND user_id = 1;
SELECT cred_id, user_id, notes FROM credential
WHERE cred_id = 1 AND user_id = 1;
ROLLBACK;

-- 6. Change a credential's password and verify the history trigger.
START TRANSACTION;
SELECT COUNT(*) INTO @history_before FROM passwordhistory WHERE cred_id = 1;
UPDATE credential
SET encrypted_password = 'DEMO_UPDATED_PASSWORD_1'
WHERE cred_id = 1 AND user_id = 1;
SELECT cred_id, encrypted_password FROM credential
WHERE cred_id = 1 AND user_id = 1;
SELECT @history_before AS history_before, COUNT(*) AS history_after,
       COUNT(*) = @history_before + 1 AS trigger_passed
FROM passwordhistory WHERE cred_id = 1;
SELECT cred_id, date_changed, old_encrypted_password
FROM passwordhistory WHERE cred_id = 1
ORDER BY date_changed DESC LIMIT 1;
ROLLBACK;

-- 7. Retrieve password history for a credential owned by the user.
SELECT ph.cred_id, s.name AS site_name, ph.date_changed, ph.old_encrypted_password
FROM passwordhistory AS ph
JOIN credential AS c ON ph.cred_id = c.cred_id
JOIN site AS s ON c.site_id = s.site_id
WHERE c.user_id = 1 AND c.cred_id = 1
ORDER BY ph.date_changed DESC;

-- 8. Record a successful login and view recent login history.
START TRANSACTION;
INSERT INTO loginhistory (user_id, login_time, success)
VALUES (1, CURRENT_TIMESTAMP(6), 1);
SELECT user_id, login_time, success FROM loginhistory
WHERE user_id = 1 ORDER BY login_time DESC LIMIT 10;
ROLLBACK;

-- 9. Retrieve a user's master security question.
SELECT msq.sq_id, sq.question, msq.answer_hash
FROM mastersecurityquestion AS msq
JOIN securityquestion AS sq ON msq.sq_id = sq.sq_id
WHERE msq.user_id = 1 ORDER BY msq.sq_id;

-- 10. Retrieve security questions for a credential owned by the user.
SELECT csq.sq_id, s.name AS site_name, sq.question, csq.answer_encrypted
FROM credentialsecurityquestion AS csq
JOIN securityquestion AS sq ON csq.sq_id = sq.sq_id
JOIN credential AS c ON csq.cred_id = c.cred_id
JOIN site AS s ON c.site_id = s.site_id
WHERE c.user_id = 1 AND c.cred_id = 1 ORDER BY csq.sq_id;

-- 11. Update a saved credential's username and email.
START TRANSACTION;
UPDATE username AS un
JOIN credential AS c ON c.username_id = un.username_id
SET un.username = 'maya_updated', un.email = 'maya.updated@example.com'
WHERE c.cred_id = 1 AND c.user_id = 1;
SELECT c.cred_id, un.username, un.email
FROM credential AS c
JOIN username AS un ON c.username_id = un.username_id
WHERE c.cred_id = 1 AND c.user_id = 1;
ROLLBACK;

-- 12. Add a credential using the stored procedure (commits changes).
CALL add_credential(1, 1, 'milestone2_test_account',
    'milestone2.test@example.com', 'DEMO_TEST_PASSWORD',
    'Temporary credential for milestone 2 testing');
SELECT c.cred_id, c.user_id, s.name AS site_name, un.username,
       un.email, c.encrypted_password, c.notes
FROM credential AS c
JOIN site AS s ON c.site_id = s.site_id
JOIN username AS un ON c.username_id = un.username_id
WHERE c.user_id = 1 AND un.username = 'milestone2_test_account';

-- 13. Delete the temporary credential (commits changes).
-- HISTORICAL IDs: our test returned cred_id=162 and username_id=162.
-- Replace BOTH IDs with the values from your own query 12 result before running.
CALL delete_credential(1, 162);
SELECT COUNT(*) AS remaining_test_credentials FROM credential WHERE cred_id = 162;
SELECT COUNT(*) AS remaining_test_usernames FROM username WHERE username_id = 162;

-- 14. Register a user with a master security question (commits changes).
CALL register_user('Milestone', 'Test', 'milestone2_test_user',
    'DEMO_MASTER_PASSWORD_HASH', 'milestone2.user@example.com',
    'What was the name of your first school?', 'DEMO_SECURITY_ANSWER_HASH');
SELECT u.user_id, u.username, u.email, msq.sq_id, sq.question, msq.answer_hash
FROM `user` AS u
JOIN mastersecurityquestion AS msq ON u.user_id = msq.user_id
JOIN securityquestion AS sq ON msq.sq_id = sq.sq_id
WHERE u.username = 'milestone2_test_user';

-- 15. Clean up the temporary registration test data.
-- HISTORICAL IDs: our test returned user_id=21 and sq_id=338.
-- Replace EVERY occurrence of these IDs with your query 14 result before running.
-- This is test cleanup, not a general app account-deletion feature.
START TRANSACTION;
DELETE FROM mastersecurityquestion WHERE user_id = 21 AND sq_id = 338;
DELETE FROM securityquestion
WHERE sq_id = 338
  AND NOT EXISTS (SELECT 1 FROM mastersecurityquestion WHERE sq_id = 338)
  AND NOT EXISTS (SELECT 1 FROM credentialsecurityquestion WHERE sq_id = 338);
DELETE FROM `user` WHERE user_id = 21 AND username = 'milestone2_test_user';
COMMIT;
SELECT
    (SELECT COUNT(*) FROM `user` WHERE user_id = 21) AS remaining_test_users,
    (SELECT COUNT(*) FROM mastersecurityquestion WHERE user_id = 21)
        AS remaining_test_master_questions,
    (SELECT COUNT(*) FROM securityquestion WHERE sq_id = 338)
        AS remaining_test_questions;

-- 16. Verify that a credential question cannot also be a master question.
-- EXPECTED ERROR 1644: A security question cannot belong to both subtypes.
INSERT INTO mastersecurityquestion (sq_id, user_id, answer_hash)
VALUES (21, 1, 'DEMO_TEST_ANSWER_HASH');

-- 17. Verify that a master question cannot also be a credential question.
-- EXPECTED ERROR 1644: A security question cannot belong to both subtypes.
INSERT INTO credentialsecurityquestion (sq_id, cred_id, answer_encrypted)
VALUES (1, 1, 'DEMO_TEST_ANSWER');

-- 18. Verify that updating a master question cannot create a subtype conflict.
-- EXPECTED ERROR 1644: A security question cannot belong to both subtypes.
UPDATE mastersecurityquestion SET sq_id = 21 WHERE sq_id = 1 AND user_id = 1;

-- 19. Verify that updating a credential question cannot create a subtype conflict.
-- EXPECTED ERROR 1644: A security question cannot belong to both subtypes.
UPDATE credentialsecurityquestion SET sq_id = 1 WHERE sq_id = 21 AND cred_id = 1;

-- 20. Verify final row counts after testing.
-- Expected: user 20, loginhistory 501, credential 160, username 160,
-- site 40, passwordhistory 240, securityquestion 180,
-- mastersecurityquestion 20, credentialsecurityquestion 160, category 8.
SELECT 'user' AS table_name, COUNT(*) AS row_count FROM `user`
UNION ALL SELECT 'loginhistory', COUNT(*) FROM loginhistory
UNION ALL SELECT 'credential', COUNT(*) FROM credential
UNION ALL SELECT 'username', COUNT(*) FROM username
UNION ALL SELECT 'site', COUNT(*) FROM site
UNION ALL SELECT 'passwordhistory', COUNT(*) FROM passwordhistory
UNION ALL SELECT 'securityquestion', COUNT(*) FROM securityquestion
UNION ALL SELECT 'mastersecurityquestion', COUNT(*) FROM mastersecurityquestion
UNION ALL SELECT 'credentialsecurityquestion', COUNT(*) FROM credentialsecurityquestion
UNION ALL SELECT 'category', COUNT(*) FROM category;
