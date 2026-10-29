-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1:3307
-- Generation Time: Oct 22, 2026 at 02:39 AM
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `password_manager`
--
CREATE DATABASE IF NOT EXISTS `password_manager` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE `password_manager`;

DELIMITER $$
--
-- Procedures
--
CREATE DEFINER=`root`@`localhost` PROCEDURE `add_credential` (IN `p_user_id` INT, IN `p_site_id` INT, IN `p_username` VARCHAR(100), IN `p_email` VARCHAR(255), IN `p_encrypted_password` TEXT, IN `p_notes` TEXT)   BEGIN
    DECLARE v_username_id INT;
    DECLARE v_cred_id INT;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    INSERT INTO `Username` (username, email)
    VALUES (p_username, p_email);

    SET v_username_id = LAST_INSERT_ID();

    INSERT INTO `Credential` (
        user_id,
        site_id,
        username_id,
        encrypted_password,
        notes
    )
    VALUES (
        p_user_id,
        p_site_id,
        v_username_id,
        p_encrypted_password,
        p_notes
    );

    SET v_cred_id = LAST_INSERT_ID();

    COMMIT;

    SELECT
        v_cred_id AS new_cred_id,
        v_username_id AS new_username_id;
END$$

CREATE DEFINER=`root`@`localhost` PROCEDURE `check_question_subtype` (IN `p_sq_id` INT, IN `p_subtype` CHAR(1))   BEGIN
    DECLARE v_parent_id INT DEFAULT NULL;
    DECLARE v_conflict_id INT DEFAULT NULL;
    DECLARE v_no_row INT DEFAULT 0;

    DECLARE CONTINUE HANDLER FOR NOT FOUND
        SET v_no_row = 1;

    -- Coordinate changes involving the same parent question.
    SELECT sq_id INTO v_parent_id
    FROM `SecurityQuestion`
    WHERE sq_id = p_sq_id
    FOR UPDATE;

    IF v_parent_id IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Parent security question does not exist';
    END IF;

    IF p_subtype = 'M' THEN

        SELECT sq_id INTO v_conflict_id
        FROM `CredentialSecurityQuestion`
        WHERE sq_id = p_sq_id
        LIMIT 1
        FOR UPDATE;

    ELSEIF p_subtype = 'C' THEN

        SELECT sq_id INTO v_conflict_id
        FROM `MasterSecurityQuestion`
        WHERE sq_id = p_sq_id
        LIMIT 1
        FOR UPDATE;

    ELSE
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT = 'Invalid security question subtype';
    END IF;

    IF v_conflict_id IS NOT NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT =
                'A security question cannot belong to both subtypes';
    END IF;
END$$

CREATE DEFINER=`root`@`localhost` PROCEDURE `delete_credential` (IN `p_user_id` INT, IN `p_cred_id` INT)   BEGIN
    DECLARE v_username_id INT DEFAULT NULL;
    DECLARE v_sq_id INT;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    -- Check ownership and lock the credential during deletion.
    SELECT username_id INTO v_username_id
    FROM `Credential`
    WHERE cred_id = p_cred_id
      AND user_id = p_user_id
    FOR UPDATE;

    IF v_username_id IS NULL THEN
        SIGNAL SQLSTATE '45000'
            SET MESSAGE_TEXT =
                'Credential not found or not owned by this user';
    END IF;

    DELETE FROM `PasswordHistory`
    WHERE cred_id = p_cred_id;

    -- Remove each credential-question link.
    SELECT MIN(sq_id) INTO v_sq_id
    FROM `CredentialSecurityQuestion`
    WHERE cred_id = p_cred_id;

    WHILE v_sq_id IS NOT NULL DO
        DELETE FROM `CredentialSecurityQuestion`
        WHERE cred_id = p_cred_id
          AND sq_id = v_sq_id;

        -- Remove the parent question only if nobody still uses it.
        DELETE FROM `SecurityQuestion`
        WHERE sq_id = v_sq_id
          AND NOT EXISTS (
              SELECT 1
              FROM `MasterSecurityQuestion`
              WHERE sq_id = v_sq_id
          )
          AND NOT EXISTS (
              SELECT 1
              FROM `CredentialSecurityQuestion`
              WHERE sq_id = v_sq_id
          );

        SELECT MIN(sq_id) INTO v_sq_id
        FROM `CredentialSecurityQuestion`
        WHERE cred_id = p_cred_id;
    END WHILE;

    DELETE FROM `Credential`
    WHERE cred_id = p_cred_id
      AND user_id = p_user_id;

    DELETE FROM `Username`
    WHERE username_id = v_username_id;

    COMMIT;

    SELECT p_cred_id AS deleted_cred_id;
END$$

CREATE DEFINER=`root`@`localhost` PROCEDURE `register_user` (IN `p_first_name` VARCHAR(100), IN `p_last_name` VARCHAR(100), IN `p_username` VARCHAR(100), IN `p_master_password_hash` VARCHAR(255), IN `p_email` VARCHAR(255), IN `p_question` VARCHAR(255), IN `p_answer_hash` VARCHAR(255))   BEGIN
    DECLARE v_user_id INT;
    DECLARE v_sq_id INT;

    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
        ROLLBACK;
        RESIGNAL;
    END;

    START TRANSACTION;

    INSERT INTO `User` (
        first_name,
        last_name,
        username,
        master_password_hash,
        email
    )
    VALUES (
        p_first_name,
        p_last_name,
        p_username,
        p_master_password_hash,
        p_email
    );

    SET v_user_id = LAST_INSERT_ID();

    INSERT INTO `SecurityQuestion` (question)
    VALUES (p_question);

    SET v_sq_id = LAST_INSERT_ID();

    INSERT INTO `MasterSecurityQuestion` (
        sq_id,
        user_id,
        answer_hash
    )
    VALUES (
        v_sq_id,
        v_user_id,
        p_answer_hash
    );

    COMMIT;

    SELECT v_user_id AS new_user_id;
END$$

DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `category`
--

CREATE TABLE `category` (
  `category_id` int(11) NOT NULL,
  `category_name` varchar(100) NOT NULL,
  `description` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `category`
--

INSERT INTO `category` (`category_id`, `category_name`, `description`) VALUES
(1, 'Email', 'Email and messaging services'),
(2, 'Finance', 'Banking, payments, and financial services'),
(3, 'Shopping', 'Online stores and marketplaces'),
(4, 'Education', 'Learning platforms and university services'),
(5, 'Entertainment', 'Music, video, and gaming services'),
(6, 'Social Media', 'Social networking and community platforms'),
(7, 'Work', 'Productivity and professional services'),
(8, 'Utilities', 'Cloud storage and other online tools');

-- --------------------------------------------------------

--
-- Table structure for table `credential`
--

CREATE TABLE `credential` (
  `cred_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `site_id` int(11) NOT NULL,
  `username_id` int(11) NOT NULL,
  `date_added` datetime(6) NOT NULL DEFAULT current_timestamp(6),
  `encrypted_password` text NOT NULL,
  `notes` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `credential`
--

INSERT INTO `credential` (`cred_id`, `user_id`, `site_id`, `username_id`, `date_added`, `encrypted_password`, `notes`) VALUES
(1, 1, 1, 1, '2026-09-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_1', 'Primary email account'),
(2, 1, 6, 2, '2026-09-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_2', 'Personal finance account'),
(3, 1, 11, 3, '2026-09-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_3', 'Online shopping account'),
(4, 1, 16, 4, '2026-09-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_4', 'Learning account'),
(5, 1, 21, 5, '2026-08-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_5', 'Entertainment subscription'),
(6, 1, 26, 6, '2026-08-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_6', 'Personal social account'),
(7, 1, 31, 7, '2026-08-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_7', 'Work and productivity account'),
(8, 1, 36, 8, '2026-08-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_8', NULL),
(9, 2, 2, 9, '2026-07-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_9', 'Primary email account'),
(10, 2, 7, 10, '2026-07-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_10', 'Personal finance account'),
(11, 2, 12, 11, '2026-07-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_11', 'Online shopping account'),
(12, 2, 17, 12, '2026-07-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_12', 'Learning account'),
(13, 2, 22, 13, '2026-07-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_13', 'Entertainment subscription'),
(14, 2, 27, 14, '2026-06-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_14', 'Personal social account'),
(15, 2, 32, 15, '2026-06-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_15', 'Work and productivity account'),
(16, 2, 37, 16, '2026-06-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_16', NULL),
(17, 3, 3, 17, '2026-06-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_17', 'Primary email account'),
(18, 3, 8, 18, '2026-05-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_18', 'Personal finance account'),
(19, 3, 13, 19, '2026-05-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_19', 'Online shopping account'),
(20, 3, 18, 20, '2026-05-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_20', 'Learning account'),
(21, 3, 23, 21, '2026-05-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_21', 'Entertainment subscription'),
(22, 3, 28, 22, '2026-04-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_22', 'Personal social account'),
(23, 3, 33, 23, '2026-04-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_23', 'Work and productivity account'),
(24, 3, 38, 24, '2026-04-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_24', NULL),
(25, 4, 4, 25, '2026-04-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_25', 'Primary email account'),
(26, 4, 9, 26, '2026-09-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_26', 'Personal finance account'),
(27, 4, 14, 27, '2026-09-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_27', 'Online shopping account'),
(28, 4, 19, 28, '2026-09-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_28', 'Learning account'),
(29, 4, 24, 29, '2026-09-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_29', 'Entertainment subscription'),
(30, 4, 29, 30, '2026-09-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_30', 'Personal social account'),
(31, 4, 34, 31, '2026-08-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_31', 'Work and productivity account'),
(32, 4, 39, 32, '2026-08-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_32', NULL),
(33, 5, 5, 33, '2026-08-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_33', 'Primary email account'),
(34, 5, 10, 34, '2026-08-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_34', 'Personal finance account'),
(35, 5, 15, 35, '2026-07-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_35', 'Online shopping account'),
(36, 5, 20, 36, '2026-07-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_36', 'Learning account'),
(37, 5, 25, 37, '2026-07-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_37', 'Entertainment subscription'),
(38, 5, 30, 38, '2026-07-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_38', 'Personal social account'),
(39, 5, 35, 39, '2026-06-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_39', 'Work and productivity account'),
(40, 5, 40, 40, '2026-06-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_40', NULL),
(41, 6, 1, 41, '2026-06-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_41', 'Primary email account'),
(42, 6, 6, 42, '2026-06-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_42', 'Personal finance account'),
(43, 6, 11, 43, '2026-06-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_43', 'Online shopping account'),
(44, 6, 16, 44, '2026-05-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_44', 'Learning account'),
(45, 6, 21, 45, '2026-05-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_45', 'Entertainment subscription'),
(46, 6, 26, 46, '2026-05-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_46', 'Personal social account'),
(47, 6, 31, 47, '2026-05-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_47', 'Work and productivity account'),
(48, 6, 36, 48, '2026-04-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_48', NULL),
(49, 7, 2, 49, '2026-04-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_49', 'Primary email account'),
(50, 7, 7, 50, '2026-04-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_50', 'Personal finance account'),
(51, 7, 12, 51, '2026-04-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_51', 'Online shopping account'),
(52, 7, 17, 52, '2026-09-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_52', 'Learning account'),
(53, 7, 22, 53, '2026-09-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_53', 'Entertainment subscription'),
(54, 7, 27, 54, '2026-09-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_54', 'Personal social account'),
(55, 7, 32, 55, '2026-09-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_55', 'Work and productivity account'),
(56, 7, 37, 56, '2026-08-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_56', NULL),
(57, 8, 3, 57, '2026-08-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_57', 'Primary email account'),
(58, 8, 8, 58, '2026-08-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_58', 'Personal finance account'),
(59, 8, 13, 59, '2026-08-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_59', 'Online shopping account'),
(60, 8, 18, 60, '2026-08-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_60', 'Learning account'),
(61, 8, 23, 61, '2026-07-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_61', 'Entertainment subscription'),
(62, 8, 28, 62, '2026-07-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_62', 'Personal social account'),
(63, 8, 33, 63, '2026-07-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_63', 'Work and productivity account'),
(64, 8, 38, 64, '2026-07-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_64', NULL),
(65, 9, 4, 65, '2026-06-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_65', 'Primary email account'),
(66, 9, 9, 66, '2026-06-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_66', 'Personal finance account'),
(67, 9, 14, 67, '2026-06-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_67', 'Online shopping account'),
(68, 9, 19, 68, '2026-06-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_68', 'Learning account'),
(69, 9, 24, 69, '2026-05-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_69', 'Entertainment subscription'),
(70, 9, 29, 70, '2026-05-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_70', 'Personal social account'),
(71, 9, 34, 71, '2026-05-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_71', 'Work and productivity account'),
(72, 9, 39, 72, '2026-05-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_72', NULL),
(73, 10, 5, 73, '2026-05-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_73', 'Primary email account'),
(74, 10, 10, 74, '2026-04-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_74', 'Personal finance account'),
(75, 10, 15, 75, '2026-04-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_75', 'Online shopping account'),
(76, 10, 20, 76, '2026-04-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_76', 'Learning account'),
(77, 10, 25, 77, '2026-04-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_77', 'Entertainment subscription'),
(78, 10, 30, 78, '2026-09-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_78', 'Personal social account'),
(79, 10, 35, 79, '2026-09-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_79', 'Work and productivity account'),
(80, 10, 40, 80, '2026-09-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_80', NULL),
(81, 11, 1, 81, '2026-09-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_81', 'Primary email account'),
(82, 11, 6, 82, '2026-08-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_82', 'Personal finance account'),
(83, 11, 11, 83, '2026-08-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_83', 'Online shopping account'),
(84, 11, 16, 84, '2026-08-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_84', 'Learning account'),
(85, 11, 21, 85, '2026-08-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_85', 'Entertainment subscription'),
(86, 11, 26, 86, '2026-07-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_86', 'Personal social account'),
(87, 11, 31, 87, '2026-07-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_87', 'Work and productivity account'),
(88, 11, 36, 88, '2026-07-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_88', NULL),
(89, 12, 2, 89, '2026-07-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_89', 'Primary email account'),
(90, 12, 7, 90, '2026-07-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_90', 'Personal finance account'),
(91, 12, 12, 91, '2026-06-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_91', 'Online shopping account'),
(92, 12, 17, 92, '2026-06-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_92', 'Learning account'),
(93, 12, 22, 93, '2026-06-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_93', 'Entertainment subscription'),
(94, 12, 27, 94, '2026-06-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_94', 'Personal social account'),
(95, 12, 32, 95, '2026-05-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_95', 'Work and productivity account'),
(96, 12, 37, 96, '2026-05-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_96', NULL),
(97, 13, 3, 97, '2026-05-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_97', 'Primary email account'),
(98, 13, 8, 98, '2026-05-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_98', 'Personal finance account'),
(99, 13, 13, 99, '2026-05-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_99', 'Online shopping account'),
(100, 13, 18, 100, '2026-04-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_100', 'Learning account'),
(101, 13, 23, 101, '2026-04-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_101', 'Entertainment subscription'),
(102, 13, 28, 102, '2026-04-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_102', 'Personal social account'),
(103, 13, 33, 103, '2026-09-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_103', 'Work and productivity account'),
(104, 13, 38, 104, '2026-09-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_104', NULL),
(105, 14, 4, 105, '2026-09-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_105', 'Primary email account'),
(106, 14, 9, 106, '2026-09-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_106', 'Personal finance account'),
(107, 14, 14, 107, '2026-09-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_107', 'Online shopping account'),
(108, 14, 19, 108, '2026-08-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_108', 'Learning account'),
(109, 14, 24, 109, '2026-08-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_109', 'Entertainment subscription'),
(110, 14, 29, 110, '2026-08-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_110', 'Personal social account'),
(111, 14, 34, 111, '2026-08-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_111', 'Work and productivity account'),
(112, 14, 39, 112, '2026-07-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_112', NULL),
(113, 15, 5, 113, '2026-07-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_113', 'Primary email account'),
(114, 15, 10, 114, '2026-07-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_114', 'Personal finance account'),
(115, 15, 15, 115, '2026-07-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_115', 'Online shopping account'),
(116, 15, 20, 116, '2026-07-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_116', 'Learning account'),
(117, 15, 25, 117, '2026-06-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_117', 'Entertainment subscription'),
(118, 15, 30, 118, '2026-06-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_118', 'Personal social account'),
(119, 15, 35, 119, '2026-06-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_119', 'Work and productivity account'),
(120, 15, 40, 120, '2026-06-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_120', NULL),
(121, 16, 1, 121, '2026-05-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_121', 'Primary email account'),
(122, 16, 6, 122, '2026-05-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_122', 'Personal finance account'),
(123, 16, 11, 123, '2026-05-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_123', 'Online shopping account'),
(124, 16, 16, 124, '2026-05-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_124', 'Learning account'),
(125, 16, 21, 125, '2026-04-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_125', 'Entertainment subscription'),
(126, 16, 26, 126, '2026-04-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_126', 'Personal social account'),
(127, 16, 31, 127, '2026-04-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_127', 'Work and productivity account'),
(128, 16, 36, 128, '2026-04-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_128', NULL),
(129, 17, 2, 129, '2026-09-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_129', 'Primary email account'),
(130, 17, 7, 130, '2026-09-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_130', 'Personal finance account'),
(131, 17, 12, 131, '2026-09-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_131', 'Online shopping account'),
(132, 17, 17, 132, '2026-09-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_132', 'Learning account'),
(133, 17, 22, 133, '2026-08-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_133', 'Entertainment subscription'),
(134, 17, 27, 134, '2026-08-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_134', 'Personal social account'),
(135, 17, 32, 135, '2026-08-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_135', 'Work and productivity account'),
(136, 17, 37, 136, '2026-08-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_136', NULL),
(137, 18, 3, 137, '2026-08-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_137', 'Primary email account'),
(138, 18, 8, 138, '2026-07-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_138', 'Personal finance account'),
(139, 18, 13, 139, '2026-07-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_139', 'Online shopping account'),
(140, 18, 18, 140, '2026-07-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_140', 'Learning account'),
(141, 18, 23, 141, '2026-07-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_141', 'Entertainment subscription'),
(142, 18, 28, 142, '2026-06-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_142', 'Personal social account'),
(143, 18, 33, 143, '2026-06-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_143', 'Work and productivity account'),
(144, 18, 38, 144, '2026-06-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_144', NULL),
(145, 19, 4, 145, '2026-06-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_145', 'Primary email account'),
(146, 19, 9, 146, '2026-06-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_146', 'Personal finance account'),
(147, 19, 14, 147, '2026-05-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_147', 'Online shopping account'),
(148, 19, 19, 148, '2026-05-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_148', 'Learning account'),
(149, 19, 24, 149, '2026-05-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_149', 'Entertainment subscription'),
(150, 19, 29, 150, '2026-05-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_150', 'Personal social account'),
(151, 19, 34, 151, '2026-04-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_151', 'Work and productivity account'),
(152, 19, 39, 152, '2026-04-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_152', NULL),
(153, 20, 5, 153, '2026-04-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_153', 'Primary email account'),
(154, 20, 10, 154, '2026-04-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_154', 'Personal finance account'),
(155, 20, 15, 155, '2026-09-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_155', 'Online shopping account'),
(156, 20, 20, 156, '2026-09-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_156', 'Learning account'),
(157, 20, 25, 157, '2026-09-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_157', 'Entertainment subscription'),
(158, 20, 30, 158, '2026-09-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_158', 'Personal social account'),
(159, 20, 35, 159, '2026-08-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_159', 'Work and productivity account'),
(160, 20, 40, 160, '2026-08-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_160', NULL);

--
-- Triggers `credential`
--
DELIMITER $$
CREATE TRIGGER `trg_password_history` BEFORE UPDATE ON `credential` FOR EACH ROW BEGIN
    IF BINARY OLD.encrypted_password <> BINARY NEW.encrypted_password THEN
        INSERT INTO `PasswordHistory` (
            cred_id,
            date_changed,
            old_encrypted_password
        )
        VALUES (
            OLD.cred_id,
            CURRENT_TIMESTAMP(6),
            OLD.encrypted_password
        );
    END IF;
END
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `credentialsecurityquestion`
--

CREATE TABLE `credentialsecurityquestion` (
  `sq_id` int(11) NOT NULL,
  `cred_id` int(11) NOT NULL,
  `answer_encrypted` text NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `credentialsecurityquestion`
--

INSERT INTO `credentialsecurityquestion` (`sq_id`, `cred_id`, `answer_encrypted`) VALUES
(21, 1, 'DEMO_PLACEHOLDER_ANSWER_1_1'),
(23, 2, 'DEMO_PLACEHOLDER_ANSWER_2_1'),
(24, 2, 'DEMO_PLACEHOLDER_ANSWER_2_2'),
(25, 3, 'DEMO_PLACEHOLDER_ANSWER_3_1'),
(29, 5, 'DEMO_PLACEHOLDER_ANSWER_5_1'),
(31, 6, 'DEMO_PLACEHOLDER_ANSWER_6_1'),
(32, 6, 'DEMO_PLACEHOLDER_ANSWER_6_2'),
(33, 7, 'DEMO_PLACEHOLDER_ANSWER_7_1'),
(37, 9, 'DEMO_PLACEHOLDER_ANSWER_9_1'),
(39, 10, 'DEMO_PLACEHOLDER_ANSWER_10_1'),
(40, 10, 'DEMO_PLACEHOLDER_ANSWER_10_2'),
(41, 11, 'DEMO_PLACEHOLDER_ANSWER_11_1'),
(45, 13, 'DEMO_PLACEHOLDER_ANSWER_13_1'),
(47, 14, 'DEMO_PLACEHOLDER_ANSWER_14_1'),
(48, 14, 'DEMO_PLACEHOLDER_ANSWER_14_2'),
(49, 15, 'DEMO_PLACEHOLDER_ANSWER_15_1'),
(53, 17, 'DEMO_PLACEHOLDER_ANSWER_17_1'),
(55, 18, 'DEMO_PLACEHOLDER_ANSWER_18_1'),
(56, 18, 'DEMO_PLACEHOLDER_ANSWER_18_2'),
(57, 19, 'DEMO_PLACEHOLDER_ANSWER_19_1'),
(61, 21, 'DEMO_PLACEHOLDER_ANSWER_21_1'),
(63, 22, 'DEMO_PLACEHOLDER_ANSWER_22_1'),
(64, 22, 'DEMO_PLACEHOLDER_ANSWER_22_2'),
(65, 23, 'DEMO_PLACEHOLDER_ANSWER_23_1'),
(69, 25, 'DEMO_PLACEHOLDER_ANSWER_25_1'),
(71, 26, 'DEMO_PLACEHOLDER_ANSWER_26_1'),
(72, 26, 'DEMO_PLACEHOLDER_ANSWER_26_2'),
(73, 27, 'DEMO_PLACEHOLDER_ANSWER_27_1'),
(77, 29, 'DEMO_PLACEHOLDER_ANSWER_29_1'),
(79, 30, 'DEMO_PLACEHOLDER_ANSWER_30_1'),
(80, 30, 'DEMO_PLACEHOLDER_ANSWER_30_2'),
(81, 31, 'DEMO_PLACEHOLDER_ANSWER_31_1'),
(85, 33, 'DEMO_PLACEHOLDER_ANSWER_33_1'),
(87, 34, 'DEMO_PLACEHOLDER_ANSWER_34_1'),
(88, 34, 'DEMO_PLACEHOLDER_ANSWER_34_2'),
(89, 35, 'DEMO_PLACEHOLDER_ANSWER_35_1'),
(93, 37, 'DEMO_PLACEHOLDER_ANSWER_37_1'),
(95, 38, 'DEMO_PLACEHOLDER_ANSWER_38_1'),
(96, 38, 'DEMO_PLACEHOLDER_ANSWER_38_2'),
(97, 39, 'DEMO_PLACEHOLDER_ANSWER_39_1'),
(101, 41, 'DEMO_PLACEHOLDER_ANSWER_41_1'),
(103, 42, 'DEMO_PLACEHOLDER_ANSWER_42_1'),
(104, 42, 'DEMO_PLACEHOLDER_ANSWER_42_2'),
(105, 43, 'DEMO_PLACEHOLDER_ANSWER_43_1'),
(109, 45, 'DEMO_PLACEHOLDER_ANSWER_45_1'),
(111, 46, 'DEMO_PLACEHOLDER_ANSWER_46_1'),
(112, 46, 'DEMO_PLACEHOLDER_ANSWER_46_2'),
(113, 47, 'DEMO_PLACEHOLDER_ANSWER_47_1'),
(117, 49, 'DEMO_PLACEHOLDER_ANSWER_49_1'),
(119, 50, 'DEMO_PLACEHOLDER_ANSWER_50_1'),
(120, 50, 'DEMO_PLACEHOLDER_ANSWER_50_2'),
(121, 51, 'DEMO_PLACEHOLDER_ANSWER_51_1'),
(125, 53, 'DEMO_PLACEHOLDER_ANSWER_53_1'),
(127, 54, 'DEMO_PLACEHOLDER_ANSWER_54_1'),
(128, 54, 'DEMO_PLACEHOLDER_ANSWER_54_2'),
(129, 55, 'DEMO_PLACEHOLDER_ANSWER_55_1'),
(133, 57, 'DEMO_PLACEHOLDER_ANSWER_57_1'),
(135, 58, 'DEMO_PLACEHOLDER_ANSWER_58_1'),
(136, 58, 'DEMO_PLACEHOLDER_ANSWER_58_2'),
(137, 59, 'DEMO_PLACEHOLDER_ANSWER_59_1'),
(141, 61, 'DEMO_PLACEHOLDER_ANSWER_61_1'),
(143, 62, 'DEMO_PLACEHOLDER_ANSWER_62_1'),
(144, 62, 'DEMO_PLACEHOLDER_ANSWER_62_2'),
(145, 63, 'DEMO_PLACEHOLDER_ANSWER_63_1'),
(149, 65, 'DEMO_PLACEHOLDER_ANSWER_65_1'),
(151, 66, 'DEMO_PLACEHOLDER_ANSWER_66_1'),
(152, 66, 'DEMO_PLACEHOLDER_ANSWER_66_2'),
(153, 67, 'DEMO_PLACEHOLDER_ANSWER_67_1'),
(157, 69, 'DEMO_PLACEHOLDER_ANSWER_69_1'),
(159, 70, 'DEMO_PLACEHOLDER_ANSWER_70_1'),
(160, 70, 'DEMO_PLACEHOLDER_ANSWER_70_2'),
(161, 71, 'DEMO_PLACEHOLDER_ANSWER_71_1'),
(165, 73, 'DEMO_PLACEHOLDER_ANSWER_73_1'),
(167, 74, 'DEMO_PLACEHOLDER_ANSWER_74_1'),
(168, 74, 'DEMO_PLACEHOLDER_ANSWER_74_2'),
(169, 75, 'DEMO_PLACEHOLDER_ANSWER_75_1'),
(173, 77, 'DEMO_PLACEHOLDER_ANSWER_77_1'),
(175, 78, 'DEMO_PLACEHOLDER_ANSWER_78_1'),
(176, 78, 'DEMO_PLACEHOLDER_ANSWER_78_2'),
(177, 79, 'DEMO_PLACEHOLDER_ANSWER_79_1'),
(181, 81, 'DEMO_PLACEHOLDER_ANSWER_81_1'),
(183, 82, 'DEMO_PLACEHOLDER_ANSWER_82_1'),
(184, 82, 'DEMO_PLACEHOLDER_ANSWER_82_2'),
(185, 83, 'DEMO_PLACEHOLDER_ANSWER_83_1'),
(189, 85, 'DEMO_PLACEHOLDER_ANSWER_85_1'),
(191, 86, 'DEMO_PLACEHOLDER_ANSWER_86_1'),
(192, 86, 'DEMO_PLACEHOLDER_ANSWER_86_2'),
(193, 87, 'DEMO_PLACEHOLDER_ANSWER_87_1'),
(197, 89, 'DEMO_PLACEHOLDER_ANSWER_89_1'),
(199, 90, 'DEMO_PLACEHOLDER_ANSWER_90_1'),
(200, 90, 'DEMO_PLACEHOLDER_ANSWER_90_2'),
(201, 91, 'DEMO_PLACEHOLDER_ANSWER_91_1'),
(205, 93, 'DEMO_PLACEHOLDER_ANSWER_93_1'),
(207, 94, 'DEMO_PLACEHOLDER_ANSWER_94_1'),
(208, 94, 'DEMO_PLACEHOLDER_ANSWER_94_2'),
(209, 95, 'DEMO_PLACEHOLDER_ANSWER_95_1'),
(213, 97, 'DEMO_PLACEHOLDER_ANSWER_97_1'),
(215, 98, 'DEMO_PLACEHOLDER_ANSWER_98_1'),
(216, 98, 'DEMO_PLACEHOLDER_ANSWER_98_2'),
(217, 99, 'DEMO_PLACEHOLDER_ANSWER_99_1'),
(221, 101, 'DEMO_PLACEHOLDER_ANSWER_101_1'),
(223, 102, 'DEMO_PLACEHOLDER_ANSWER_102_1'),
(224, 102, 'DEMO_PLACEHOLDER_ANSWER_102_2'),
(225, 103, 'DEMO_PLACEHOLDER_ANSWER_103_1'),
(229, 105, 'DEMO_PLACEHOLDER_ANSWER_105_1'),
(231, 106, 'DEMO_PLACEHOLDER_ANSWER_106_1'),
(232, 106, 'DEMO_PLACEHOLDER_ANSWER_106_2'),
(233, 107, 'DEMO_PLACEHOLDER_ANSWER_107_1'),
(237, 109, 'DEMO_PLACEHOLDER_ANSWER_109_1'),
(239, 110, 'DEMO_PLACEHOLDER_ANSWER_110_1'),
(240, 110, 'DEMO_PLACEHOLDER_ANSWER_110_2'),
(241, 111, 'DEMO_PLACEHOLDER_ANSWER_111_1'),
(245, 113, 'DEMO_PLACEHOLDER_ANSWER_113_1'),
(247, 114, 'DEMO_PLACEHOLDER_ANSWER_114_1'),
(248, 114, 'DEMO_PLACEHOLDER_ANSWER_114_2'),
(249, 115, 'DEMO_PLACEHOLDER_ANSWER_115_1'),
(253, 117, 'DEMO_PLACEHOLDER_ANSWER_117_1'),
(255, 118, 'DEMO_PLACEHOLDER_ANSWER_118_1'),
(256, 118, 'DEMO_PLACEHOLDER_ANSWER_118_2'),
(257, 119, 'DEMO_PLACEHOLDER_ANSWER_119_1'),
(261, 121, 'DEMO_PLACEHOLDER_ANSWER_121_1'),
(263, 122, 'DEMO_PLACEHOLDER_ANSWER_122_1'),
(264, 122, 'DEMO_PLACEHOLDER_ANSWER_122_2'),
(265, 123, 'DEMO_PLACEHOLDER_ANSWER_123_1'),
(269, 125, 'DEMO_PLACEHOLDER_ANSWER_125_1'),
(271, 126, 'DEMO_PLACEHOLDER_ANSWER_126_1'),
(272, 126, 'DEMO_PLACEHOLDER_ANSWER_126_2'),
(273, 127, 'DEMO_PLACEHOLDER_ANSWER_127_1'),
(277, 129, 'DEMO_PLACEHOLDER_ANSWER_129_1'),
(279, 130, 'DEMO_PLACEHOLDER_ANSWER_130_1'),
(280, 130, 'DEMO_PLACEHOLDER_ANSWER_130_2'),
(281, 131, 'DEMO_PLACEHOLDER_ANSWER_131_1'),
(285, 133, 'DEMO_PLACEHOLDER_ANSWER_133_1'),
(287, 134, 'DEMO_PLACEHOLDER_ANSWER_134_1'),
(288, 134, 'DEMO_PLACEHOLDER_ANSWER_134_2'),
(289, 135, 'DEMO_PLACEHOLDER_ANSWER_135_1'),
(293, 137, 'DEMO_PLACEHOLDER_ANSWER_137_1'),
(295, 138, 'DEMO_PLACEHOLDER_ANSWER_138_1'),
(296, 138, 'DEMO_PLACEHOLDER_ANSWER_138_2'),
(297, 139, 'DEMO_PLACEHOLDER_ANSWER_139_1'),
(301, 141, 'DEMO_PLACEHOLDER_ANSWER_141_1'),
(303, 142, 'DEMO_PLACEHOLDER_ANSWER_142_1'),
(304, 142, 'DEMO_PLACEHOLDER_ANSWER_142_2'),
(305, 143, 'DEMO_PLACEHOLDER_ANSWER_143_1'),
(309, 145, 'DEMO_PLACEHOLDER_ANSWER_145_1'),
(311, 146, 'DEMO_PLACEHOLDER_ANSWER_146_1'),
(312, 146, 'DEMO_PLACEHOLDER_ANSWER_146_2'),
(313, 147, 'DEMO_PLACEHOLDER_ANSWER_147_1'),
(317, 149, 'DEMO_PLACEHOLDER_ANSWER_149_1'),
(319, 150, 'DEMO_PLACEHOLDER_ANSWER_150_1'),
(320, 150, 'DEMO_PLACEHOLDER_ANSWER_150_2'),
(321, 151, 'DEMO_PLACEHOLDER_ANSWER_151_1'),
(325, 153, 'DEMO_PLACEHOLDER_ANSWER_153_1'),
(327, 154, 'DEMO_PLACEHOLDER_ANSWER_154_1'),
(328, 154, 'DEMO_PLACEHOLDER_ANSWER_154_2'),
(329, 155, 'DEMO_PLACEHOLDER_ANSWER_155_1'),
(333, 157, 'DEMO_PLACEHOLDER_ANSWER_157_1'),
(335, 158, 'DEMO_PLACEHOLDER_ANSWER_158_1'),
(336, 158, 'DEMO_PLACEHOLDER_ANSWER_158_2'),
(337, 159, 'DEMO_PLACEHOLDER_ANSWER_159_1');

--
-- Triggers `credentialsecurityquestion`
--
DELIMITER $$
CREATE TRIGGER `trg_credential_question_insert` BEFORE INSERT ON `credentialsecurityquestion` FOR EACH ROW CALL check_question_subtype(NEW.sq_id, 'C')
$$
DELIMITER ;
DELIMITER $$
CREATE TRIGGER `trg_credential_question_update` BEFORE UPDATE ON `credentialsecurityquestion` FOR EACH ROW CALL check_question_subtype(NEW.sq_id, 'C')
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `loginhistory`
--

CREATE TABLE `loginhistory` (
  `user_id` int(11) NOT NULL,
  `login_time` datetime(6) NOT NULL DEFAULT current_timestamp(6),
  `success` tinyint(4) NOT NULL
) ;

--
-- Dumping data for table `loginhistory`
--

INSERT INTO `loginhistory` (`user_id`, `login_time`, `success`) VALUES
(1, '2026-09-26 08:13:00.000000', 1),
(1, '2026-09-27 08:13:00.000000', 1),
(1, '2026-09-28 08:13:00.000000', 1),
(1, '2026-09-29 08:13:00.000000', 1),
(1, '2026-09-30 08:13:00.000000', 0),
(1, '2026-10-01 08:13:00.000000', 1),
(1, '2026-10-02 08:13:00.000000', 1),
(1, '2026-10-03 08:13:00.000000', 1),
(1, '2026-10-04 08:13:00.000000', 1),
(1, '2026-10-05 08:13:00.000000', 0),
(1, '2026-10-06 08:13:00.000000', 1),
(1, '2026-10-07 08:13:00.000000', 1),
(1, '2026-10-08 08:13:00.000000', 1),
(1, '2026-10-09 08:13:00.000000', 1),
(1, '2026-10-10 08:13:00.000000', 0),
(1, '2026-10-11 08:13:00.000000', 1),
(1, '2026-10-12 08:13:00.000000', 1),
(1, '2026-10-13 08:13:00.000000', 1),
(1, '2026-10-14 08:13:00.000000', 1),
(1, '2026-10-15 08:13:00.000000', 0),
(1, '2026-10-16 08:13:00.000000', 1),
(1, '2026-10-17 08:13:00.000000', 1),
(1, '2026-10-18 08:13:00.000000', 1),
(1, '2026-10-19 08:13:00.000000', 1),
(1, '2026-10-20 08:13:00.000000', 0),
(1, '2026-10-21 18:55:22.499885', 1),
(2, '2026-09-26 08:26:00.000000', 1),
(2, '2026-09-27 08:26:00.000000', 1),
(2, '2026-09-28 08:26:00.000000', 1),
(2, '2026-09-29 08:26:00.000000', 0),
(2, '2026-09-30 08:26:00.000000', 1),
(2, '2026-10-01 08:26:00.000000', 1),
(2, '2026-10-02 08:26:00.000000', 1),
(2, '2026-10-03 08:26:00.000000', 1),
(2, '2026-10-04 08:26:00.000000', 0),
(2, '2026-10-05 08:26:00.000000', 1),
(2, '2026-10-06 08:26:00.000000', 1),
(2, '2026-10-07 08:26:00.000000', 1),
(2, '2026-10-08 08:26:00.000000', 1),
(2, '2026-10-09 08:26:00.000000', 0),
(2, '2026-10-10 08:26:00.000000', 1),
(2, '2026-10-11 08:26:00.000000', 1),
(2, '2026-10-12 08:26:00.000000', 1),
(2, '2026-10-13 08:26:00.000000', 1),
(2, '2026-10-14 08:26:00.000000', 0),
(2, '2026-10-15 08:26:00.000000', 1),
(2, '2026-10-16 08:26:00.000000', 1),
(2, '2026-10-17 08:26:00.000000', 1),
(2, '2026-10-18 08:26:00.000000', 1),
(2, '2026-10-19 08:26:00.000000', 0),
(2, '2026-10-20 08:26:00.000000', 1),
(3, '2026-09-26 08:39:00.000000', 1),
(3, '2026-09-27 08:39:00.000000', 1),
(3, '2026-09-28 08:39:00.000000', 0),
(3, '2026-09-29 08:39:00.000000', 1),
(3, '2026-09-30 08:39:00.000000', 1),
(3, '2026-10-01 08:39:00.000000', 1),
(3, '2026-10-02 08:39:00.000000', 1),
(3, '2026-10-03 08:39:00.000000', 0),
(3, '2026-10-04 08:39:00.000000', 1),
(3, '2026-10-05 08:39:00.000000', 1),
(3, '2026-10-06 08:39:00.000000', 1),
(3, '2026-10-07 08:39:00.000000', 1),
(3, '2026-10-08 08:39:00.000000', 0),
(3, '2026-10-09 08:39:00.000000', 1),
(3, '2026-10-10 08:39:00.000000', 1),
(3, '2026-10-11 08:39:00.000000', 1),
(3, '2026-10-12 08:39:00.000000', 1),
(3, '2026-10-13 08:39:00.000000', 0),
(3, '2026-10-14 08:39:00.000000', 1),
(3, '2026-10-15 08:39:00.000000', 1),
(3, '2026-10-16 08:39:00.000000', 1),
(3, '2026-10-17 08:39:00.000000', 1),
(3, '2026-10-18 08:39:00.000000', 0),
(3, '2026-10-19 08:39:00.000000', 1),
(3, '2026-10-20 08:39:00.000000', 1),
(4, '2026-09-26 08:52:00.000000', 1),
(4, '2026-09-27 08:52:00.000000', 0),
(4, '2026-09-28 08:52:00.000000', 1),
(4, '2026-09-29 08:52:00.000000', 1),
(4, '2026-09-30 08:52:00.000000', 1),
(4, '2026-10-01 08:52:00.000000', 1),
(4, '2026-10-02 08:52:00.000000', 0),
(4, '2026-10-03 08:52:00.000000', 1),
(4, '2026-10-04 08:52:00.000000', 1),
(4, '2026-10-05 08:52:00.000000', 1),
(4, '2026-10-06 08:52:00.000000', 1),
(4, '2026-10-07 08:52:00.000000', 0),
(4, '2026-10-08 08:52:00.000000', 1),
(4, '2026-10-09 08:52:00.000000', 1),
(4, '2026-10-10 08:52:00.000000', 1),
(4, '2026-10-11 08:52:00.000000', 1),
(4, '2026-10-12 08:52:00.000000', 0),
(4, '2026-10-13 08:52:00.000000', 1),
(4, '2026-10-14 08:52:00.000000', 1),
(4, '2026-10-15 08:52:00.000000', 1),
(4, '2026-10-16 08:52:00.000000', 1),
(4, '2026-10-17 08:52:00.000000', 0),
(4, '2026-10-18 08:52:00.000000', 1),
(4, '2026-10-19 08:52:00.000000', 1),
(4, '2026-10-20 08:52:00.000000', 1),
(5, '2026-09-26 09:05:00.000000', 0),
(5, '2026-09-27 09:05:00.000000', 1),
(5, '2026-09-28 09:05:00.000000', 1),
(5, '2026-09-29 09:05:00.000000', 1),
(5, '2026-09-30 09:05:00.000000', 1),
(5, '2026-10-01 09:05:00.000000', 0),
(5, '2026-10-02 09:05:00.000000', 1),
(5, '2026-10-03 09:05:00.000000', 1),
(5, '2026-10-04 09:05:00.000000', 1),
(5, '2026-10-05 09:05:00.000000', 1),
(5, '2026-10-06 09:05:00.000000', 0),
(5, '2026-10-07 09:05:00.000000', 1),
(5, '2026-10-08 09:05:00.000000', 1),
(5, '2026-10-09 09:05:00.000000', 1),
(5, '2026-10-10 09:05:00.000000', 1),
(5, '2026-10-11 09:05:00.000000', 0),
(5, '2026-10-12 09:05:00.000000', 1),
(5, '2026-10-13 09:05:00.000000', 1),
(5, '2026-10-14 09:05:00.000000', 1),
(5, '2026-10-15 09:05:00.000000', 1),
(5, '2026-10-16 09:05:00.000000', 0),
(5, '2026-10-17 09:05:00.000000', 1),
(5, '2026-10-18 09:05:00.000000', 1),
(5, '2026-10-19 09:05:00.000000', 1),
(5, '2026-10-20 09:05:00.000000', 1),
(6, '2026-09-26 09:18:00.000000', 1),
(6, '2026-09-27 09:18:00.000000', 1),
(6, '2026-09-28 09:18:00.000000', 1),
(6, '2026-09-29 09:18:00.000000', 1),
(6, '2026-09-30 09:18:00.000000', 0),
(6, '2026-10-01 09:18:00.000000', 1),
(6, '2026-10-02 09:18:00.000000', 1),
(6, '2026-10-03 09:18:00.000000', 1),
(6, '2026-10-04 09:18:00.000000', 1),
(6, '2026-10-05 09:18:00.000000', 0),
(6, '2026-10-06 09:18:00.000000', 1),
(6, '2026-10-07 09:18:00.000000', 1),
(6, '2026-10-08 09:18:00.000000', 1),
(6, '2026-10-09 09:18:00.000000', 1),
(6, '2026-10-10 09:18:00.000000', 0),
(6, '2026-10-11 09:18:00.000000', 1),
(6, '2026-10-12 09:18:00.000000', 1),
(6, '2026-10-13 09:18:00.000000', 1),
(6, '2026-10-14 09:18:00.000000', 1),
(6, '2026-10-15 09:18:00.000000', 0),
(6, '2026-10-16 09:18:00.000000', 1),
(6, '2026-10-17 09:18:00.000000', 1),
(6, '2026-10-18 09:18:00.000000', 1),
(6, '2026-10-19 09:18:00.000000', 1),
(6, '2026-10-20 09:18:00.000000', 0),
(7, '2026-09-26 09:31:00.000000', 1),
(7, '2026-09-27 09:31:00.000000', 1),
(7, '2026-09-28 09:31:00.000000', 1),
(7, '2026-09-29 09:31:00.000000', 0),
(7, '2026-09-30 09:31:00.000000', 1),
(7, '2026-10-01 09:31:00.000000', 1),
(7, '2026-10-02 09:31:00.000000', 1),
(7, '2026-10-03 09:31:00.000000', 1),
(7, '2026-10-04 09:31:00.000000', 0),
(7, '2026-10-05 09:31:00.000000', 1),
(7, '2026-10-06 09:31:00.000000', 1),
(7, '2026-10-07 09:31:00.000000', 1),
(7, '2026-10-08 09:31:00.000000', 1),
(7, '2026-10-09 09:31:00.000000', 0),
(7, '2026-10-10 09:31:00.000000', 1),
(7, '2026-10-11 09:31:00.000000', 1),
(7, '2026-10-12 09:31:00.000000', 1),
(7, '2026-10-13 09:31:00.000000', 1),
(7, '2026-10-14 09:31:00.000000', 0),
(7, '2026-10-15 09:31:00.000000', 1),
(7, '2026-10-16 09:31:00.000000', 1),
(7, '2026-10-17 09:31:00.000000', 1),
(7, '2026-10-18 09:31:00.000000', 1),
(7, '2026-10-19 09:31:00.000000', 0),
(7, '2026-10-20 09:31:00.000000', 1),
(8, '2026-09-26 09:44:00.000000', 1),
(8, '2026-09-27 09:44:00.000000', 1),
(8, '2026-09-28 09:44:00.000000', 0),
(8, '2026-09-29 09:44:00.000000', 1),
(8, '2026-09-30 09:44:00.000000', 1),
(8, '2026-10-01 09:44:00.000000', 1),
(8, '2026-10-02 09:44:00.000000', 1),
(8, '2026-10-03 09:44:00.000000', 0),
(8, '2026-10-04 09:44:00.000000', 1),
(8, '2026-10-05 09:44:00.000000', 1),
(8, '2026-10-06 09:44:00.000000', 1),
(8, '2026-10-07 09:44:00.000000', 1),
(8, '2026-10-08 09:44:00.000000', 0),
(8, '2026-10-09 09:44:00.000000', 1),
(8, '2026-10-10 09:44:00.000000', 1),
(8, '2026-10-11 09:44:00.000000', 1),
(8, '2026-10-12 09:44:00.000000', 1),
(8, '2026-10-13 09:44:00.000000', 0),
(8, '2026-10-14 09:44:00.000000', 1),
(8, '2026-10-15 09:44:00.000000', 1),
(8, '2026-10-16 09:44:00.000000', 1),
(8, '2026-10-17 09:44:00.000000', 1),
(8, '2026-10-18 09:44:00.000000', 0),
(8, '2026-10-19 09:44:00.000000', 1),
(8, '2026-10-20 09:44:00.000000', 1),
(9, '2026-09-26 09:57:00.000000', 1),
(9, '2026-09-27 09:57:00.000000', 0),
(9, '2026-09-28 09:57:00.000000', 1),
(9, '2026-09-29 09:57:00.000000', 1),
(9, '2026-09-30 09:57:00.000000', 1),
(9, '2026-10-01 09:57:00.000000', 1),
(9, '2026-10-02 09:57:00.000000', 0),
(9, '2026-10-03 09:57:00.000000', 1),
(9, '2026-10-04 09:57:00.000000', 1),
(9, '2026-10-05 09:57:00.000000', 1),
(9, '2026-10-06 09:57:00.000000', 1),
(9, '2026-10-07 09:57:00.000000', 0),
(9, '2026-10-08 09:57:00.000000', 1),
(9, '2026-10-09 09:57:00.000000', 1),
(9, '2026-10-10 09:57:00.000000', 1),
(9, '2026-10-11 09:57:00.000000', 1),
(9, '2026-10-12 09:57:00.000000', 0),
(9, '2026-10-13 09:57:00.000000', 1),
(9, '2026-10-14 09:57:00.000000', 1),
(9, '2026-10-15 09:57:00.000000', 1),
(9, '2026-10-16 09:57:00.000000', 1),
(9, '2026-10-17 09:57:00.000000', 0),
(9, '2026-10-18 09:57:00.000000', 1),
(9, '2026-10-19 09:57:00.000000', 1),
(9, '2026-10-20 09:57:00.000000', 1),
(10, '2026-09-26 10:10:00.000000', 0),
(10, '2026-09-27 10:10:00.000000', 1),
(10, '2026-09-28 10:10:00.000000', 1),
(10, '2026-09-29 10:10:00.000000', 1),
(10, '2026-09-30 10:10:00.000000', 1),
(10, '2026-10-01 10:10:00.000000', 0),
(10, '2026-10-02 10:10:00.000000', 1),
(10, '2026-10-03 10:10:00.000000', 1),
(10, '2026-10-04 10:10:00.000000', 1),
(10, '2026-10-05 10:10:00.000000', 1),
(10, '2026-10-06 10:10:00.000000', 0),
(10, '2026-10-07 10:10:00.000000', 1),
(10, '2026-10-08 10:10:00.000000', 1),
(10, '2026-10-09 10:10:00.000000', 1),
(10, '2026-10-10 10:10:00.000000', 1),
(10, '2026-10-11 10:10:00.000000', 0),
(10, '2026-10-12 10:10:00.000000', 1),
(10, '2026-10-13 10:10:00.000000', 1),
(10, '2026-10-14 10:10:00.000000', 1),
(10, '2026-10-15 10:10:00.000000', 1),
(10, '2026-10-16 10:10:00.000000', 0),
(10, '2026-10-17 10:10:00.000000', 1),
(10, '2026-10-18 10:10:00.000000', 1),
(10, '2026-10-19 10:10:00.000000', 1),
(10, '2026-10-20 10:10:00.000000', 1),
(11, '2026-09-26 10:23:00.000000', 1),
(11, '2026-09-27 10:23:00.000000', 1),
(11, '2026-09-28 10:23:00.000000', 1),
(11, '2026-09-29 10:23:00.000000', 1),
(11, '2026-09-30 10:23:00.000000', 0),
(11, '2026-10-01 10:23:00.000000', 1),
(11, '2026-10-02 10:23:00.000000', 1),
(11, '2026-10-03 10:23:00.000000', 1),
(11, '2026-10-04 10:23:00.000000', 1),
(11, '2026-10-05 10:23:00.000000', 0),
(11, '2026-10-06 10:23:00.000000', 1),
(11, '2026-10-07 10:23:00.000000', 1),
(11, '2026-10-08 10:23:00.000000', 1),
(11, '2026-10-09 10:23:00.000000', 1),
(11, '2026-10-10 10:23:00.000000', 0),
(11, '2026-10-11 10:23:00.000000', 1),
(11, '2026-10-12 10:23:00.000000', 1),
(11, '2026-10-13 10:23:00.000000', 1),
(11, '2026-10-14 10:23:00.000000', 1),
(11, '2026-10-15 10:23:00.000000', 0),
(11, '2026-10-16 10:23:00.000000', 1),
(11, '2026-10-17 10:23:00.000000', 1),
(11, '2026-10-18 10:23:00.000000', 1),
(11, '2026-10-19 10:23:00.000000', 1),
(11, '2026-10-20 10:23:00.000000', 0),
(12, '2026-09-26 10:36:00.000000', 1),
(12, '2026-09-27 10:36:00.000000', 1),
(12, '2026-09-28 10:36:00.000000', 1),
(12, '2026-09-29 10:36:00.000000', 0),
(12, '2026-09-30 10:36:00.000000', 1),
(12, '2026-10-01 10:36:00.000000', 1),
(12, '2026-10-02 10:36:00.000000', 1),
(12, '2026-10-03 10:36:00.000000', 1),
(12, '2026-10-04 10:36:00.000000', 0),
(12, '2026-10-05 10:36:00.000000', 1),
(12, '2026-10-06 10:36:00.000000', 1),
(12, '2026-10-07 10:36:00.000000', 1),
(12, '2026-10-08 10:36:00.000000', 1),
(12, '2026-10-09 10:36:00.000000', 0),
(12, '2026-10-10 10:36:00.000000', 1),
(12, '2026-10-11 10:36:00.000000', 1),
(12, '2026-10-12 10:36:00.000000', 1),
(12, '2026-10-13 10:36:00.000000', 1),
(12, '2026-10-14 10:36:00.000000', 0),
(12, '2026-10-15 10:36:00.000000', 1),
(12, '2026-10-16 10:36:00.000000', 1),
(12, '2026-10-17 10:36:00.000000', 1),
(12, '2026-10-18 10:36:00.000000', 1),
(12, '2026-10-19 10:36:00.000000', 0),
(12, '2026-10-20 10:36:00.000000', 1),
(13, '2026-09-26 10:49:00.000000', 1),
(13, '2026-09-27 10:49:00.000000', 1),
(13, '2026-09-28 10:49:00.000000', 0),
(13, '2026-09-29 10:49:00.000000', 1),
(13, '2026-09-30 10:49:00.000000', 1),
(13, '2026-10-01 10:49:00.000000', 1),
(13, '2026-10-02 10:49:00.000000', 1),
(13, '2026-10-03 10:49:00.000000', 0),
(13, '2026-10-04 10:49:00.000000', 1),
(13, '2026-10-05 10:49:00.000000', 1),
(13, '2026-10-06 10:49:00.000000', 1),
(13, '2026-10-07 10:49:00.000000', 1),
(13, '2026-10-08 10:49:00.000000', 0),
(13, '2026-10-09 10:49:00.000000', 1),
(13, '2026-10-10 10:49:00.000000', 1),
(13, '2026-10-11 10:49:00.000000', 1),
(13, '2026-10-12 10:49:00.000000', 1),
(13, '2026-10-13 10:49:00.000000', 0),
(13, '2026-10-14 10:49:00.000000', 1),
(13, '2026-10-15 10:49:00.000000', 1),
(13, '2026-10-16 10:49:00.000000', 1),
(13, '2026-10-17 10:49:00.000000', 1),
(13, '2026-10-18 10:49:00.000000', 0),
(13, '2026-10-19 10:49:00.000000', 1),
(13, '2026-10-20 10:49:00.000000', 1),
(14, '2026-09-26 11:02:00.000000', 1),
(14, '2026-09-27 11:02:00.000000', 0),
(14, '2026-09-28 11:02:00.000000', 1),
(14, '2026-09-29 11:02:00.000000', 1),
(14, '2026-09-30 11:02:00.000000', 1),
(14, '2026-10-01 11:02:00.000000', 1),
(14, '2026-10-02 11:02:00.000000', 0),
(14, '2026-10-03 11:02:00.000000', 1),
(14, '2026-10-04 11:02:00.000000', 1),
(14, '2026-10-05 11:02:00.000000', 1),
(14, '2026-10-06 11:02:00.000000', 1),
(14, '2026-10-07 11:02:00.000000', 0),
(14, '2026-10-08 11:02:00.000000', 1),
(14, '2026-10-09 11:02:00.000000', 1),
(14, '2026-10-10 11:02:00.000000', 1),
(14, '2026-10-11 11:02:00.000000', 1),
(14, '2026-10-12 11:02:00.000000', 0),
(14, '2026-10-13 11:02:00.000000', 1),
(14, '2026-10-14 11:02:00.000000', 1),
(14, '2026-10-15 11:02:00.000000', 1),
(14, '2026-10-16 11:02:00.000000', 1),
(14, '2026-10-17 11:02:00.000000', 0),
(14, '2026-10-18 11:02:00.000000', 1),
(14, '2026-10-19 11:02:00.000000', 1),
(14, '2026-10-20 11:02:00.000000', 1),
(15, '2026-09-26 11:15:00.000000', 0),
(15, '2026-09-27 11:15:00.000000', 1),
(15, '2026-09-28 11:15:00.000000', 1),
(15, '2026-09-29 11:15:00.000000', 1),
(15, '2026-09-30 11:15:00.000000', 1),
(15, '2026-10-01 11:15:00.000000', 0),
(15, '2026-10-02 11:15:00.000000', 1),
(15, '2026-10-03 11:15:00.000000', 1),
(15, '2026-10-04 11:15:00.000000', 1),
(15, '2026-10-05 11:15:00.000000', 1),
(15, '2026-10-06 11:15:00.000000', 0),
(15, '2026-10-07 11:15:00.000000', 1),
(15, '2026-10-08 11:15:00.000000', 1),
(15, '2026-10-09 11:15:00.000000', 1),
(15, '2026-10-10 11:15:00.000000', 1),
(15, '2026-10-11 11:15:00.000000', 0),
(15, '2026-10-12 11:15:00.000000', 1),
(15, '2026-10-13 11:15:00.000000', 1),
(15, '2026-10-14 11:15:00.000000', 1),
(15, '2026-10-15 11:15:00.000000', 1),
(15, '2026-10-16 11:15:00.000000', 0),
(15, '2026-10-17 11:15:00.000000', 1),
(15, '2026-10-18 11:15:00.000000', 1),
(15, '2026-10-19 11:15:00.000000', 1),
(15, '2026-10-20 11:15:00.000000', 1),
(16, '2026-09-26 11:28:00.000000', 1),
(16, '2026-09-27 11:28:00.000000', 1),
(16, '2026-09-28 11:28:00.000000', 1),
(16, '2026-09-29 11:28:00.000000', 1),
(16, '2026-09-30 11:28:00.000000', 0),
(16, '2026-10-01 11:28:00.000000', 1),
(16, '2026-10-02 11:28:00.000000', 1),
(16, '2026-10-03 11:28:00.000000', 1),
(16, '2026-10-04 11:28:00.000000', 1),
(16, '2026-10-05 11:28:00.000000', 0),
(16, '2026-10-06 11:28:00.000000', 1),
(16, '2026-10-07 11:28:00.000000', 1),
(16, '2026-10-08 11:28:00.000000', 1),
(16, '2026-10-09 11:28:00.000000', 1),
(16, '2026-10-10 11:28:00.000000', 0),
(16, '2026-10-11 11:28:00.000000', 1),
(16, '2026-10-12 11:28:00.000000', 1),
(16, '2026-10-13 11:28:00.000000', 1),
(16, '2026-10-14 11:28:00.000000', 1),
(16, '2026-10-15 11:28:00.000000', 0),
(16, '2026-10-16 11:28:00.000000', 1),
(16, '2026-10-17 11:28:00.000000', 1),
(16, '2026-10-18 11:28:00.000000', 1),
(16, '2026-10-19 11:28:00.000000', 1),
(16, '2026-10-20 11:28:00.000000', 0),
(17, '2026-09-26 11:41:00.000000', 1),
(17, '2026-09-27 11:41:00.000000', 1),
(17, '2026-09-28 11:41:00.000000', 1),
(17, '2026-09-29 11:41:00.000000', 0),
(17, '2026-09-30 11:41:00.000000', 1),
(17, '2026-10-01 11:41:00.000000', 1),
(17, '2026-10-02 11:41:00.000000', 1),
(17, '2026-10-03 11:41:00.000000', 1),
(17, '2026-10-04 11:41:00.000000', 0),
(17, '2026-10-05 11:41:00.000000', 1),
(17, '2026-10-06 11:41:00.000000', 1),
(17, '2026-10-07 11:41:00.000000', 1),
(17, '2026-10-08 11:41:00.000000', 1),
(17, '2026-10-09 11:41:00.000000', 0),
(17, '2026-10-10 11:41:00.000000', 1),
(17, '2026-10-11 11:41:00.000000', 1),
(17, '2026-10-12 11:41:00.000000', 1),
(17, '2026-10-13 11:41:00.000000', 1),
(17, '2026-10-14 11:41:00.000000', 0),
(17, '2026-10-15 11:41:00.000000', 1),
(17, '2026-10-16 11:41:00.000000', 1),
(17, '2026-10-17 11:41:00.000000', 1),
(17, '2026-10-18 11:41:00.000000', 1),
(17, '2026-10-19 11:41:00.000000', 0),
(17, '2026-10-20 11:41:00.000000', 1),
(18, '2026-09-26 11:54:00.000000', 1),
(18, '2026-09-27 11:54:00.000000', 1),
(18, '2026-09-28 11:54:00.000000', 0),
(18, '2026-09-29 11:54:00.000000', 1),
(18, '2026-09-30 11:54:00.000000', 1),
(18, '2026-10-01 11:54:00.000000', 1),
(18, '2026-10-02 11:54:00.000000', 1),
(18, '2026-10-03 11:54:00.000000', 0),
(18, '2026-10-04 11:54:00.000000', 1),
(18, '2026-10-05 11:54:00.000000', 1),
(18, '2026-10-06 11:54:00.000000', 1),
(18, '2026-10-07 11:54:00.000000', 1),
(18, '2026-10-08 11:54:00.000000', 0),
(18, '2026-10-09 11:54:00.000000', 1),
(18, '2026-10-10 11:54:00.000000', 1),
(18, '2026-10-11 11:54:00.000000', 1),
(18, '2026-10-12 11:54:00.000000', 1),
(18, '2026-10-13 11:54:00.000000', 0),
(18, '2026-10-14 11:54:00.000000', 1),
(18, '2026-10-15 11:54:00.000000', 1),
(18, '2026-10-16 11:54:00.000000', 1),
(18, '2026-10-17 11:54:00.000000', 1),
(18, '2026-10-18 11:54:00.000000', 0),
(18, '2026-10-19 11:54:00.000000', 1),
(18, '2026-10-20 11:54:00.000000', 1),
(19, '2026-09-26 12:07:00.000000', 1),
(19, '2026-09-27 12:07:00.000000', 0),
(19, '2026-09-28 12:07:00.000000', 1),
(19, '2026-09-29 12:07:00.000000', 1),
(19, '2026-09-30 12:07:00.000000', 1),
(19, '2026-10-01 12:07:00.000000', 1),
(19, '2026-10-02 12:07:00.000000', 0),
(19, '2026-10-03 12:07:00.000000', 1),
(19, '2026-10-04 12:07:00.000000', 1),
(19, '2026-10-05 12:07:00.000000', 1),
(19, '2026-10-06 12:07:00.000000', 1),
(19, '2026-10-07 12:07:00.000000', 0),
(19, '2026-10-08 12:07:00.000000', 1),
(19, '2026-10-09 12:07:00.000000', 1),
(19, '2026-10-10 12:07:00.000000', 1),
(19, '2026-10-11 12:07:00.000000', 1),
(19, '2026-10-12 12:07:00.000000', 0),
(19, '2026-10-13 12:07:00.000000', 1),
(19, '2026-10-14 12:07:00.000000', 1),
(19, '2026-10-15 12:07:00.000000', 1),
(19, '2026-10-16 12:07:00.000000', 1),
(19, '2026-10-17 12:07:00.000000', 0),
(19, '2026-10-18 12:07:00.000000', 1),
(19, '2026-10-19 12:07:00.000000', 1),
(19, '2026-10-20 12:07:00.000000', 1),
(20, '2026-09-26 12:20:00.000000', 0),
(20, '2026-09-27 12:20:00.000000', 1),
(20, '2026-09-28 12:20:00.000000', 1),
(20, '2026-09-29 12:20:00.000000', 1),
(20, '2026-09-30 12:20:00.000000', 1),
(20, '2026-10-01 12:20:00.000000', 0),
(20, '2026-10-02 12:20:00.000000', 1),
(20, '2026-10-03 12:20:00.000000', 1),
(20, '2026-10-04 12:20:00.000000', 1),
(20, '2026-10-05 12:20:00.000000', 1),
(20, '2026-10-06 12:20:00.000000', 0),
(20, '2026-10-07 12:20:00.000000', 1),
(20, '2026-10-08 12:20:00.000000', 1),
(20, '2026-10-09 12:20:00.000000', 1),
(20, '2026-10-10 12:20:00.000000', 1),
(20, '2026-10-11 12:20:00.000000', 0),
(20, '2026-10-12 12:20:00.000000', 1),
(20, '2026-10-13 12:20:00.000000', 1),
(20, '2026-10-14 12:20:00.000000', 1),
(20, '2026-10-15 12:20:00.000000', 1),
(20, '2026-10-16 12:20:00.000000', 0),
(20, '2026-10-17 12:20:00.000000', 1),
(20, '2026-10-18 12:20:00.000000', 1),
(20, '2026-10-19 12:20:00.000000', 1),
(20, '2026-10-20 12:20:00.000000', 1);

-- --------------------------------------------------------

--
-- Table structure for table `mastersecurityquestion`
--

CREATE TABLE `mastersecurityquestion` (
  `sq_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `answer_hash` varchar(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `mastersecurityquestion`
--

INSERT INTO `mastersecurityquestion` (`sq_id`, `user_id`, `answer_hash`) VALUES
(1, 1, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(2, 2, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(3, 3, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(4, 4, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(5, 5, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(6, 6, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(7, 7, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(8, 8, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(9, 9, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(10, 10, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(11, 11, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(12, 12, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(13, 13, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(14, 14, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(15, 15, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(16, 16, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(17, 17, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(18, 18, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(19, 19, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W'),
(20, 20, '$2b$12$YsCHH7D/eijQlHslyHH2uOkJJxFAeV1tMCiyb7PvdriP/ZOGYXx5W');

--
-- Triggers `mastersecurityquestion`
--
DELIMITER $$
CREATE TRIGGER `trg_master_question_insert` BEFORE INSERT ON `mastersecurityquestion` FOR EACH ROW CALL check_question_subtype(NEW.sq_id, 'M')
$$
DELIMITER ;
DELIMITER $$
CREATE TRIGGER `trg_master_question_update` BEFORE UPDATE ON `mastersecurityquestion` FOR EACH ROW CALL check_question_subtype(NEW.sq_id, 'M')
$$
DELIMITER ;

-- --------------------------------------------------------

--
-- Table structure for table `passwordhistory`
--

CREATE TABLE `passwordhistory` (
  `cred_id` int(11) NOT NULL,
  `date_changed` datetime(6) NOT NULL DEFAULT current_timestamp(6),
  `old_encrypted_password` text NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `passwordhistory`
--

INSERT INTO `passwordhistory` (`cred_id`, `date_changed`, `old_encrypted_password`) VALUES
(1, '2026-09-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_1_OLD_1'),
(2, '2026-09-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_2_OLD_1'),
(2, '2026-09-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_2_OLD_2'),
(3, '2026-09-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_3_OLD_1'),
(3, '2026-09-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_3_OLD_2'),
(3, '2026-09-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_3_OLD_3'),
(5, '2026-08-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_5_OLD_1'),
(6, '2026-08-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_6_OLD_1'),
(6, '2026-08-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_6_OLD_2'),
(7, '2026-08-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_7_OLD_1'),
(7, '2026-08-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_7_OLD_2'),
(7, '2026-08-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_7_OLD_3'),
(9, '2026-08-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_9_OLD_1'),
(10, '2026-07-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_10_OLD_1'),
(10, '2026-07-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_10_OLD_2'),
(11, '2026-07-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_11_OLD_1'),
(11, '2026-07-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_11_OLD_2'),
(11, '2026-07-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_11_OLD_3'),
(13, '2026-07-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_13_OLD_1'),
(14, '2026-06-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_14_OLD_1'),
(14, '2026-07-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_14_OLD_2'),
(15, '2026-06-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_15_OLD_1'),
(15, '2026-06-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_15_OLD_2'),
(15, '2026-06-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_15_OLD_3'),
(17, '2026-06-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_17_OLD_1'),
(18, '2026-05-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_18_OLD_1'),
(18, '2026-06-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_18_OLD_2'),
(19, '2026-05-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_19_OLD_1'),
(19, '2026-05-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_19_OLD_2'),
(19, '2026-05-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_19_OLD_3'),
(21, '2026-05-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_21_OLD_1'),
(22, '2026-05-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_22_OLD_1'),
(22, '2026-05-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_22_OLD_2'),
(23, '2026-04-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_23_OLD_1'),
(23, '2026-04-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_23_OLD_2'),
(23, '2026-05-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_23_OLD_3'),
(25, '2026-04-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_25_OLD_1'),
(26, '2026-10-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_26_OLD_1'),
(26, '2026-10-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_26_OLD_2'),
(27, '2026-09-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_27_OLD_1'),
(27, '2026-09-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_27_OLD_2'),
(27, '2026-10-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_27_OLD_3'),
(29, '2026-09-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_29_OLD_1'),
(30, '2026-09-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_30_OLD_1'),
(30, '2026-09-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_30_OLD_2'),
(31, '2026-08-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_31_OLD_1'),
(31, '2026-08-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_31_OLD_2'),
(31, '2026-09-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_31_OLD_3'),
(33, '2026-08-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_33_OLD_1'),
(34, '2026-08-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_34_OLD_1'),
(34, '2026-08-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_34_OLD_2'),
(35, '2026-07-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_35_OLD_1'),
(35, '2026-08-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_35_OLD_2'),
(35, '2026-08-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_35_OLD_3'),
(37, '2026-07-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_37_OLD_1'),
(38, '2026-07-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_38_OLD_1'),
(38, '2026-07-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_38_OLD_2'),
(39, '2026-07-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_39_OLD_1'),
(39, '2026-07-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_39_OLD_2'),
(39, '2026-07-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_39_OLD_3'),
(41, '2026-06-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_41_OLD_1'),
(42, '2026-06-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_42_OLD_1'),
(42, '2026-06-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_42_OLD_2'),
(43, '2026-06-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_43_OLD_1'),
(43, '2026-06-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_43_OLD_2'),
(43, '2026-06-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_43_OLD_3'),
(45, '2026-05-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_45_OLD_1'),
(46, '2026-05-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_46_OLD_1'),
(46, '2026-05-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_46_OLD_2'),
(47, '2026-05-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_47_OLD_1'),
(47, '2026-05-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_47_OLD_2'),
(47, '2026-05-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_47_OLD_3'),
(49, '2026-04-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_49_OLD_1'),
(50, '2026-04-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_50_OLD_1'),
(50, '2026-04-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_50_OLD_2'),
(51, '2026-04-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_51_OLD_1'),
(51, '2026-04-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_51_OLD_2'),
(51, '2026-04-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_51_OLD_3'),
(53, '2026-09-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_53_OLD_1'),
(54, '2026-09-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_54_OLD_1'),
(54, '2026-09-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_54_OLD_2'),
(55, '2026-09-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_55_OLD_1'),
(55, '2026-09-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_55_OLD_2'),
(55, '2026-09-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_55_OLD_3'),
(57, '2026-08-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_57_OLD_1'),
(58, '2026-08-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_58_OLD_1'),
(58, '2026-08-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_58_OLD_2'),
(59, '2026-08-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_59_OLD_1'),
(59, '2026-08-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_59_OLD_2'),
(59, '2026-08-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_59_OLD_3'),
(61, '2026-07-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_61_OLD_1'),
(62, '2026-07-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_62_OLD_1'),
(62, '2026-07-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_62_OLD_2'),
(63, '2026-07-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_63_OLD_1'),
(63, '2026-07-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_63_OLD_2'),
(63, '2026-07-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_63_OLD_3'),
(65, '2026-07-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_65_OLD_1'),
(66, '2026-06-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_66_OLD_1'),
(66, '2026-06-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_66_OLD_2'),
(67, '2026-06-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_67_OLD_1'),
(67, '2026-06-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_67_OLD_2'),
(67, '2026-06-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_67_OLD_3'),
(69, '2026-06-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_69_OLD_1'),
(70, '2026-05-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_70_OLD_1'),
(70, '2026-05-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_70_OLD_2'),
(71, '2026-05-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_71_OLD_1'),
(71, '2026-05-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_71_OLD_2'),
(71, '2026-05-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_71_OLD_3'),
(73, '2026-05-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_73_OLD_1'),
(74, '2026-04-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_74_OLD_1'),
(74, '2026-05-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_74_OLD_2'),
(75, '2026-04-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_75_OLD_1'),
(75, '2026-04-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_75_OLD_2'),
(75, '2026-04-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_75_OLD_3'),
(77, '2026-04-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_77_OLD_1'),
(78, '2026-09-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_78_OLD_1'),
(78, '2026-10-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_78_OLD_2'),
(79, '2026-09-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_79_OLD_1'),
(79, '2026-09-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_79_OLD_2'),
(79, '2026-09-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_79_OLD_3'),
(81, '2026-09-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_81_OLD_1'),
(82, '2026-08-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_82_OLD_1'),
(82, '2026-09-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_82_OLD_2'),
(83, '2026-08-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_83_OLD_1'),
(83, '2026-08-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_83_OLD_2'),
(83, '2026-08-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_83_OLD_3'),
(85, '2026-08-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_85_OLD_1'),
(86, '2026-08-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_86_OLD_1'),
(86, '2026-08-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_86_OLD_2'),
(87, '2026-07-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_87_OLD_1'),
(87, '2026-07-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_87_OLD_2'),
(87, '2026-08-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_87_OLD_3'),
(89, '2026-07-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_89_OLD_1'),
(90, '2026-07-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_90_OLD_1'),
(90, '2026-07-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_90_OLD_2'),
(91, '2026-06-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_91_OLD_1'),
(91, '2026-07-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_91_OLD_2'),
(91, '2026-07-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_91_OLD_3'),
(93, '2026-06-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_93_OLD_1'),
(94, '2026-06-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_94_OLD_1'),
(94, '2026-06-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_94_OLD_2'),
(95, '2026-06-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_95_OLD_1'),
(95, '2026-06-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_95_OLD_2'),
(95, '2026-06-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_95_OLD_3'),
(97, '2026-05-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_97_OLD_1'),
(98, '2026-05-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_98_OLD_1'),
(98, '2026-05-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_98_OLD_2'),
(99, '2026-05-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_99_OLD_1'),
(99, '2026-05-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_99_OLD_2'),
(99, '2026-05-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_99_OLD_3'),
(101, '2026-04-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_101_OLD_1'),
(102, '2026-04-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_102_OLD_1'),
(102, '2026-04-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_102_OLD_2'),
(103, '2026-10-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_103_OLD_1'),
(103, '2026-10-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_103_OLD_2'),
(103, '2026-10-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_103_OLD_3'),
(105, '2026-09-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_105_OLD_1'),
(106, '2026-09-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_106_OLD_1'),
(106, '2026-09-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_106_OLD_2'),
(107, '2026-09-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_107_OLD_1'),
(107, '2026-09-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_107_OLD_2'),
(107, '2026-09-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_107_OLD_3'),
(109, '2026-08-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_109_OLD_1'),
(110, '2026-08-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_110_OLD_1'),
(110, '2026-08-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_110_OLD_2'),
(111, '2026-08-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_111_OLD_1'),
(111, '2026-08-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_111_OLD_2'),
(111, '2026-08-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_111_OLD_3'),
(113, '2026-07-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_113_OLD_1'),
(114, '2026-07-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_114_OLD_1'),
(114, '2026-07-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_114_OLD_2'),
(115, '2026-07-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_115_OLD_1'),
(115, '2026-07-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_115_OLD_2'),
(115, '2026-07-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_115_OLD_3'),
(117, '2026-06-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_117_OLD_1'),
(118, '2026-06-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_118_OLD_1'),
(118, '2026-06-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_118_OLD_2'),
(119, '2026-06-13 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_119_OLD_1'),
(119, '2026-06-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_119_OLD_2'),
(119, '2026-06-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_119_OLD_3'),
(121, '2026-05-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_121_OLD_1'),
(122, '2026-05-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_122_OLD_1'),
(122, '2026-05-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_122_OLD_2'),
(123, '2026-05-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_123_OLD_1'),
(123, '2026-05-19 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_123_OLD_2'),
(123, '2026-05-22 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_123_OLD_3'),
(125, '2026-05-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_125_OLD_1'),
(126, '2026-04-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_126_OLD_1'),
(126, '2026-04-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_126_OLD_2'),
(127, '2026-04-18 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_127_OLD_1'),
(127, '2026-04-21 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_127_OLD_2'),
(127, '2026-04-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_127_OLD_3'),
(129, '2026-10-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_129_OLD_1'),
(130, '2026-09-24 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_130_OLD_1'),
(130, '2026-09-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_130_OLD_2'),
(131, '2026-09-17 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_131_OLD_1'),
(131, '2026-09-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_131_OLD_2'),
(131, '2026-09-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_131_OLD_3'),
(133, '2026-09-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_133_OLD_1'),
(134, '2026-08-27 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_134_OLD_1'),
(134, '2026-08-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_134_OLD_2'),
(135, '2026-08-20 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_135_OLD_1'),
(135, '2026-08-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_135_OLD_2'),
(135, '2026-08-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_135_OLD_3'),
(137, '2026-08-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_137_OLD_1'),
(138, '2026-07-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_138_OLD_1'),
(138, '2026-08-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_138_OLD_2'),
(139, '2026-07-23 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_139_OLD_1'),
(139, '2026-07-26 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_139_OLD_2'),
(139, '2026-07-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_139_OLD_3'),
(141, '2026-07-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_141_OLD_1'),
(142, '2026-07-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_142_OLD_1'),
(142, '2026-07-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_142_OLD_2'),
(143, '2026-06-25 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_143_OLD_1'),
(143, '2026-06-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_143_OLD_2'),
(143, '2026-07-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_143_OLD_3'),
(145, '2026-06-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_145_OLD_1'),
(146, '2026-06-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_146_OLD_1'),
(146, '2026-06-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_146_OLD_2'),
(147, '2026-05-28 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_147_OLD_1'),
(147, '2026-05-31 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_147_OLD_2'),
(147, '2026-06-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_147_OLD_3'),
(149, '2026-05-14 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_149_OLD_1'),
(150, '2026-05-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_150_OLD_1'),
(150, '2026-05-10 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_150_OLD_2'),
(151, '2026-04-30 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_151_OLD_1'),
(151, '2026-05-03 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_151_OLD_2'),
(151, '2026-05-06 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_151_OLD_3'),
(153, '2026-04-16 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_153_OLD_1'),
(154, '2026-04-09 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_154_OLD_1'),
(154, '2026-04-12 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_154_OLD_2'),
(155, '2026-09-29 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_155_OLD_1'),
(155, '2026-10-02 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_155_OLD_2'),
(155, '2026-10-05 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_155_OLD_3'),
(157, '2026-09-15 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_157_OLD_1'),
(158, '2026-09-08 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_158_OLD_1'),
(158, '2026-09-11 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_158_OLD_2'),
(159, '2026-09-01 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_159_OLD_1'),
(159, '2026-09-04 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_159_OLD_2'),
(159, '2026-09-07 10:00:00.000000', 'DEMO_PLACEHOLDER_PASSWORD_159_OLD_3');

-- --------------------------------------------------------

--
-- Table structure for table `securityquestion`
--

CREATE TABLE `securityquestion` (
  `sq_id` int(11) NOT NULL,
  `question` varchar(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `securityquestion`
--

INSERT INTO `securityquestion` (`sq_id`, `question`) VALUES
(1, 'What was the name of your first school?'),
(2, 'What was the name of your first school?'),
(3, 'What was the name of your first school?'),
(4, 'What was the name of your first school?'),
(5, 'What was the name of your first school?'),
(6, 'What was the name of your first school?'),
(7, 'What was the name of your first school?'),
(8, 'What was the name of your first school?'),
(9, 'What was the name of your first school?'),
(10, 'What was the name of your first school?'),
(11, 'What was the name of your first school?'),
(12, 'What was the name of your first school?'),
(13, 'What was the name of your first school?'),
(14, 'What was the name of your first school?'),
(15, 'What was the name of your first school?'),
(16, 'What was the name of your first school?'),
(17, 'What was the name of your first school?'),
(18, 'What was the name of your first school?'),
(19, 'What was the name of your first school?'),
(20, 'What was the name of your first school?'),
(21, 'What was the name of your first pet?'),
(23, 'What was the name of your first pet?'),
(24, 'In what city were you born?'),
(25, 'What was the name of your first pet?'),
(29, 'What was the name of your first pet?'),
(31, 'What was the name of your first pet?'),
(32, 'In what city were you born?'),
(33, 'What was the name of your first pet?'),
(37, 'What was the name of your first pet?'),
(39, 'What was the name of your first pet?'),
(40, 'In what city were you born?'),
(41, 'What was the name of your first pet?'),
(45, 'What was the name of your first pet?'),
(47, 'What was the name of your first pet?'),
(48, 'In what city were you born?'),
(49, 'What was the name of your first pet?'),
(53, 'What was the name of your first pet?'),
(55, 'What was the name of your first pet?'),
(56, 'In what city were you born?'),
(57, 'What was the name of your first pet?'),
(61, 'What was the name of your first pet?'),
(63, 'What was the name of your first pet?'),
(64, 'In what city were you born?'),
(65, 'What was the name of your first pet?'),
(69, 'What was the name of your first pet?'),
(71, 'What was the name of your first pet?'),
(72, 'In what city were you born?'),
(73, 'What was the name of your first pet?'),
(77, 'What was the name of your first pet?'),
(79, 'What was the name of your first pet?'),
(80, 'In what city were you born?'),
(81, 'What was the name of your first pet?'),
(85, 'What was the name of your first pet?'),
(87, 'What was the name of your first pet?'),
(88, 'In what city were you born?'),
(89, 'What was the name of your first pet?'),
(93, 'What was the name of your first pet?'),
(95, 'What was the name of your first pet?'),
(96, 'In what city were you born?'),
(97, 'What was the name of your first pet?'),
(101, 'What was the name of your first pet?'),
(103, 'What was the name of your first pet?'),
(104, 'In what city were you born?'),
(105, 'What was the name of your first pet?'),
(109, 'What was the name of your first pet?'),
(111, 'What was the name of your first pet?'),
(112, 'In what city were you born?'),
(113, 'What was the name of your first pet?'),
(117, 'What was the name of your first pet?'),
(119, 'What was the name of your first pet?'),
(120, 'In what city were you born?'),
(121, 'What was the name of your first pet?'),
(125, 'What was the name of your first pet?'),
(127, 'What was the name of your first pet?'),
(128, 'In what city were you born?'),
(129, 'What was the name of your first pet?'),
(133, 'What was the name of your first pet?'),
(135, 'What was the name of your first pet?'),
(136, 'In what city were you born?'),
(137, 'What was the name of your first pet?'),
(141, 'What was the name of your first pet?'),
(143, 'What was the name of your first pet?'),
(144, 'In what city were you born?'),
(145, 'What was the name of your first pet?'),
(149, 'What was the name of your first pet?'),
(151, 'What was the name of your first pet?'),
(152, 'In what city were you born?'),
(153, 'What was the name of your first pet?'),
(157, 'What was the name of your first pet?'),
(159, 'What was the name of your first pet?'),
(160, 'In what city were you born?'),
(161, 'What was the name of your first pet?'),
(165, 'What was the name of your first pet?'),
(167, 'What was the name of your first pet?'),
(168, 'In what city were you born?'),
(169, 'What was the name of your first pet?'),
(173, 'What was the name of your first pet?'),
(175, 'What was the name of your first pet?'),
(176, 'In what city were you born?'),
(177, 'What was the name of your first pet?'),
(181, 'What was the name of your first pet?'),
(183, 'What was the name of your first pet?'),
(184, 'In what city were you born?'),
(185, 'What was the name of your first pet?'),
(189, 'What was the name of your first pet?'),
(191, 'What was the name of your first pet?'),
(192, 'In what city were you born?'),
(193, 'What was the name of your first pet?'),
(197, 'What was the name of your first pet?'),
(199, 'What was the name of your first pet?'),
(200, 'In what city were you born?'),
(201, 'What was the name of your first pet?'),
(205, 'What was the name of your first pet?'),
(207, 'What was the name of your first pet?'),
(208, 'In what city were you born?'),
(209, 'What was the name of your first pet?'),
(213, 'What was the name of your first pet?'),
(215, 'What was the name of your first pet?'),
(216, 'In what city were you born?'),
(217, 'What was the name of your first pet?'),
(221, 'What was the name of your first pet?'),
(223, 'What was the name of your first pet?'),
(224, 'In what city were you born?'),
(225, 'What was the name of your first pet?'),
(229, 'What was the name of your first pet?'),
(231, 'What was the name of your first pet?'),
(232, 'In what city were you born?'),
(233, 'What was the name of your first pet?'),
(237, 'What was the name of your first pet?'),
(239, 'What was the name of your first pet?'),
(240, 'In what city were you born?'),
(241, 'What was the name of your first pet?'),
(245, 'What was the name of your first pet?'),
(247, 'What was the name of your first pet?'),
(248, 'In what city were you born?'),
(249, 'What was the name of your first pet?'),
(253, 'What was the name of your first pet?'),
(255, 'What was the name of your first pet?'),
(256, 'In what city were you born?'),
(257, 'What was the name of your first pet?'),
(261, 'What was the name of your first pet?'),
(263, 'What was the name of your first pet?'),
(264, 'In what city were you born?'),
(265, 'What was the name of your first pet?'),
(269, 'What was the name of your first pet?'),
(271, 'What was the name of your first pet?'),
(272, 'In what city were you born?'),
(273, 'What was the name of your first pet?'),
(277, 'What was the name of your first pet?'),
(279, 'What was the name of your first pet?'),
(280, 'In what city were you born?'),
(281, 'What was the name of your first pet?'),
(285, 'What was the name of your first pet?'),
(287, 'What was the name of your first pet?'),
(288, 'In what city were you born?'),
(289, 'What was the name of your first pet?'),
(293, 'What was the name of your first pet?'),
(295, 'What was the name of your first pet?'),
(296, 'In what city were you born?'),
(297, 'What was the name of your first pet?'),
(301, 'What was the name of your first pet?'),
(303, 'What was the name of your first pet?'),
(304, 'In what city were you born?'),
(305, 'What was the name of your first pet?'),
(309, 'What was the name of your first pet?'),
(311, 'What was the name of your first pet?'),
(312, 'In what city were you born?'),
(313, 'What was the name of your first pet?'),
(317, 'What was the name of your first pet?'),
(319, 'What was the name of your first pet?'),
(320, 'In what city were you born?'),
(321, 'What was the name of your first pet?'),
(325, 'What was the name of your first pet?'),
(327, 'What was the name of your first pet?'),
(328, 'In what city were you born?'),
(329, 'What was the name of your first pet?'),
(333, 'What was the name of your first pet?'),
(335, 'What was the name of your first pet?'),
(336, 'In what city were you born?'),
(337, 'What was the name of your first pet?');

-- --------------------------------------------------------

--
-- Table structure for table `site`
--

CREATE TABLE `site` (
  `site_id` int(11) NOT NULL,
  `name` varchar(100) NOT NULL,
  `url` varchar(2048) NOT NULL,
  `category_id` int(11) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `site`
--

INSERT INTO `site` (`site_id`, `name`, `url`, `category_id`) VALUES
(1, 'Gmail', 'https://mail.google.com', 1),
(2, 'Outlook', 'https://outlook.live.com', 1),
(3, 'Yahoo Mail', 'https://mail.yahoo.com', 1),
(4, 'Proton Mail', 'https://mail.proton.me', 1),
(5, 'iCloud Mail', 'https://www.icloud.com/mail', 1),
(6, 'Chase', 'https://www.chase.com', 2),
(7, 'Bank of America', 'https://www.bankofamerica.com', 2),
(8, 'Capital One', 'https://www.capitalone.com', 2),
(9, 'PayPal', 'https://www.paypal.com', 2),
(10, 'Venmo', 'https://venmo.com', 2),
(11, 'Amazon', 'https://www.amazon.com', 3),
(12, 'Walmart', 'https://www.walmart.com', 3),
(13, 'Target', 'https://www.target.com', 3),
(14, 'eBay', 'https://www.ebay.com', 3),
(15, 'Etsy', 'https://www.etsy.com', 3),
(16, 'Canvas', 'https://canvas.instructure.com', 4),
(17, 'Coursera', 'https://www.coursera.org', 4),
(18, 'edX', 'https://www.edx.org', 4),
(19, 'Khan Academy', 'https://www.khanacademy.org', 4),
(20, 'Duolingo', 'https://www.duolingo.com', 4),
(21, 'Netflix', 'https://www.netflix.com', 5),
(22, 'Spotify', 'https://open.spotify.com', 5),
(23, 'Hulu', 'https://www.hulu.com', 5),
(24, 'Disney Plus', 'https://www.disneyplus.com', 5),
(25, 'Steam', 'https://store.steampowered.com', 5),
(26, 'Instagram', 'https://www.instagram.com', 6),
(27, 'Facebook', 'https://www.facebook.com', 6),
(28, 'Reddit', 'https://www.reddit.com', 6),
(29, 'TikTok', 'https://www.tiktok.com', 6),
(30, 'Discord', 'https://discord.com', 6),
(31, 'Slack', 'https://slack.com', 7),
(32, 'Notion', 'https://www.notion.so', 7),
(33, 'Trello', 'https://trello.com', 7),
(34, 'Asana', 'https://asana.com', 7),
(35, 'GitHub', 'https://github.com', 7),
(36, 'Dropbox', 'https://www.dropbox.com', 8),
(37, 'Google Drive', 'https://drive.google.com', 8),
(38, 'OneDrive', 'https://onedrive.live.com', 8),
(39, 'Box', 'https://www.box.com', 8),
(40, 'MEGA', 'https://mega.io', 8);

-- --------------------------------------------------------

--
-- Table structure for table `user`
--

CREATE TABLE `user` (
  `user_id` int(11) NOT NULL,
  `first_name` varchar(100) NOT NULL,
  `last_name` varchar(100) NOT NULL,
  `username` varchar(100) NOT NULL,
  `master_password_hash` varchar(255) NOT NULL,
  `date_created` datetime(6) NOT NULL DEFAULT current_timestamp(6),
  `email` varchar(255) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `user`
--

INSERT INTO `user` (`user_id`, `first_name`, `last_name`, `username`, `master_password_hash`, `date_created`, `email`) VALUES
(1, 'Maya', 'Patel', 'maya_patel', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-02 09:00:00.000000', 'maya.patel@example.com'),
(2, 'Daniel', 'Kim', 'daniel_kim', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-03 09:00:00.000000', 'daniel.kim@example.com'),
(3, 'Sofia', 'Garcia', 'sofia_garcia', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-04 09:00:00.000000', 'sofia.garcia@example.com'),
(4, 'Ethan', 'Brooks', 'ethan_brooks', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-05 09:00:00.000000', 'ethan.brooks@example.com'),
(5, 'Amara', 'Okafor', 'amara_okafor', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-06 09:00:00.000000', 'amara.okafor@example.com'),
(6, 'Lucas', 'Martin', 'lucas_martin', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-07 09:00:00.000000', 'lucas.martin@example.com'),
(7, 'Isabella', 'Rossi', 'isabella_rossi', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-08 09:00:00.000000', 'isabella.rossi@example.com'),
(8, 'Noah', 'Wilson', 'noah_wilson', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-09 09:00:00.000000', 'noah.wilson@example.com'),
(9, 'Aisha', 'Khan', 'aisha_khan', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-10 09:00:00.000000', 'aisha.khan@example.com'),
(10, 'Mateo', 'Lopez', 'mateo_lopez', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-11 09:00:00.000000', 'mateo.lopez@example.com'),
(11, 'Chloe', 'Nguyen', 'chloe_nguyen', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-12 09:00:00.000000', 'chloe.nguyen@example.com'),
(12, 'Oliver', 'Reed', 'oliver_reed', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-13 09:00:00.000000', 'oliver.reed@example.com'),
(13, 'Priya', 'Shah', 'priya_shah', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-14 09:00:00.000000', 'priya.shah@example.com'),
(14, 'James', 'Carter', 'james_carter', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-15 09:00:00.000000', 'james.carter@example.com'),
(15, 'Leila', 'Hassan', 'leila_hassan', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-16 09:00:00.000000', 'leila.hassan@example.com'),
(16, 'Benjamin', 'Lee', 'benjamin_lee', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-17 09:00:00.000000', 'benjamin.lee@example.com'),
(17, 'Elena', 'Petrova', 'elena_petrova', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-18 09:00:00.000000', 'elena.petrova@example.com'),
(18, 'Henry', 'Adams', 'henry_adams', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-19 09:00:00.000000', 'henry.adams@example.com'),
(19, 'Zoe', 'Thompson', 'zoe_thompson', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-20 09:00:00.000000', 'zoe.thompson@example.com'),
(20, 'Gabriel', 'Silva', 'gabriel_silva', '$2b$12$572HVNVW1QnCeGHj675DYeT6P3bmiG5Pe7LiiIesdwcIKI9jWAwEu', '2026-01-21 09:00:00.000000', 'gabriel.silva@example.com');

-- --------------------------------------------------------

--
-- Table structure for table `username`
--

CREATE TABLE `username` (
  `username_id` int(11) NOT NULL,
  `username` varchar(100) NOT NULL,
  `email` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `username`
--

INSERT INTO `username` (`username_id`, `username`, `email`) VALUES
(1, 'maya.patel@example.com', 'maya.patel@example.com'),
(2, 'maya.patel@example.com', 'maya.patel@example.com'),
(3, 'maya.patel@example.com', 'maya.patel@example.com'),
(4, 'maya_patel', 'maya.patel@example.com'),
(5, 'maya_patel', 'maya.patel@example.com'),
(6, 'maya_patel', 'maya.patel@example.com'),
(7, 'maya_patel_personal', 'maya.patel@example.com'),
(8, 'maya_patel_personal', NULL),
(9, 'daniel.kim@example.com', 'daniel.kim@example.com'),
(10, 'daniel.kim@example.com', 'daniel.kim@example.com'),
(11, 'daniel.kim@example.com', 'daniel.kim@example.com'),
(12, 'daniel_kim', 'daniel.kim@example.com'),
(13, 'daniel_kim', 'daniel.kim@example.com'),
(14, 'daniel_kim', 'daniel.kim@example.com'),
(15, 'daniel_kim_personal', 'daniel.kim@example.com'),
(16, 'daniel_kim_personal', NULL),
(17, 'sofia.garcia@example.com', 'sofia.garcia@example.com'),
(18, 'sofia.garcia@example.com', 'sofia.garcia@example.com'),
(19, 'sofia.garcia@example.com', 'sofia.garcia@example.com'),
(20, 'sofia_garcia', 'sofia.garcia@example.com'),
(21, 'sofia_garcia', 'sofia.garcia@example.com'),
(22, 'sofia_garcia', 'sofia.garcia@example.com'),
(23, 'sofia_garcia_personal', 'sofia.garcia@example.com'),
(24, 'sofia_garcia_personal', NULL),
(25, 'ethan.brooks@example.com', 'ethan.brooks@example.com'),
(26, 'ethan.brooks@example.com', 'ethan.brooks@example.com'),
(27, 'ethan.brooks@example.com', 'ethan.brooks@example.com'),
(28, 'ethan_brooks', 'ethan.brooks@example.com'),
(29, 'ethan_brooks', 'ethan.brooks@example.com'),
(30, 'ethan_brooks', 'ethan.brooks@example.com'),
(31, 'ethan_brooks_personal', 'ethan.brooks@example.com'),
(32, 'ethan_brooks_personal', NULL),
(33, 'amara.okafor@example.com', 'amara.okafor@example.com'),
(34, 'amara.okafor@example.com', 'amara.okafor@example.com'),
(35, 'amara.okafor@example.com', 'amara.okafor@example.com'),
(36, 'amara_okafor', 'amara.okafor@example.com'),
(37, 'amara_okafor', 'amara.okafor@example.com'),
(38, 'amara_okafor', 'amara.okafor@example.com'),
(39, 'amara_okafor_personal', 'amara.okafor@example.com'),
(40, 'amara_okafor_personal', NULL),
(41, 'lucas.martin@example.com', 'lucas.martin@example.com'),
(42, 'lucas.martin@example.com', 'lucas.martin@example.com'),
(43, 'lucas.martin@example.com', 'lucas.martin@example.com'),
(44, 'lucas_martin', 'lucas.martin@example.com'),
(45, 'lucas_martin', 'lucas.martin@example.com'),
(46, 'lucas_martin', 'lucas.martin@example.com'),
(47, 'lucas_martin_personal', 'lucas.martin@example.com'),
(48, 'lucas_martin_personal', NULL),
(49, 'isabella.rossi@example.com', 'isabella.rossi@example.com'),
(50, 'isabella.rossi@example.com', 'isabella.rossi@example.com'),
(51, 'isabella.rossi@example.com', 'isabella.rossi@example.com'),
(52, 'isabella_rossi', 'isabella.rossi@example.com'),
(53, 'isabella_rossi', 'isabella.rossi@example.com'),
(54, 'isabella_rossi', 'isabella.rossi@example.com'),
(55, 'isabella_rossi_personal', 'isabella.rossi@example.com'),
(56, 'isabella_rossi_personal', NULL),
(57, 'noah.wilson@example.com', 'noah.wilson@example.com'),
(58, 'noah.wilson@example.com', 'noah.wilson@example.com'),
(59, 'noah.wilson@example.com', 'noah.wilson@example.com'),
(60, 'noah_wilson', 'noah.wilson@example.com'),
(61, 'noah_wilson', 'noah.wilson@example.com'),
(62, 'noah_wilson', 'noah.wilson@example.com'),
(63, 'noah_wilson_personal', 'noah.wilson@example.com'),
(64, 'noah_wilson_personal', NULL),
(65, 'aisha.khan@example.com', 'aisha.khan@example.com'),
(66, 'aisha.khan@example.com', 'aisha.khan@example.com'),
(67, 'aisha.khan@example.com', 'aisha.khan@example.com'),
(68, 'aisha_khan', 'aisha.khan@example.com'),
(69, 'aisha_khan', 'aisha.khan@example.com'),
(70, 'aisha_khan', 'aisha.khan@example.com'),
(71, 'aisha_khan_personal', 'aisha.khan@example.com'),
(72, 'aisha_khan_personal', NULL),
(73, 'mateo.lopez@example.com', 'mateo.lopez@example.com'),
(74, 'mateo.lopez@example.com', 'mateo.lopez@example.com'),
(75, 'mateo.lopez@example.com', 'mateo.lopez@example.com'),
(76, 'mateo_lopez', 'mateo.lopez@example.com'),
(77, 'mateo_lopez', 'mateo.lopez@example.com'),
(78, 'mateo_lopez', 'mateo.lopez@example.com'),
(79, 'mateo_lopez_personal', 'mateo.lopez@example.com'),
(80, 'mateo_lopez_personal', NULL),
(81, 'chloe.nguyen@example.com', 'chloe.nguyen@example.com'),
(82, 'chloe.nguyen@example.com', 'chloe.nguyen@example.com'),
(83, 'chloe.nguyen@example.com', 'chloe.nguyen@example.com'),
(84, 'chloe_nguyen', 'chloe.nguyen@example.com'),
(85, 'chloe_nguyen', 'chloe.nguyen@example.com'),
(86, 'chloe_nguyen', 'chloe.nguyen@example.com'),
(87, 'chloe_nguyen_personal', 'chloe.nguyen@example.com'),
(88, 'chloe_nguyen_personal', NULL),
(89, 'oliver.reed@example.com', 'oliver.reed@example.com'),
(90, 'oliver.reed@example.com', 'oliver.reed@example.com'),
(91, 'oliver.reed@example.com', 'oliver.reed@example.com'),
(92, 'oliver_reed', 'oliver.reed@example.com'),
(93, 'oliver_reed', 'oliver.reed@example.com'),
(94, 'oliver_reed', 'oliver.reed@example.com'),
(95, 'oliver_reed_personal', 'oliver.reed@example.com'),
(96, 'oliver_reed_personal', NULL),
(97, 'priya.shah@example.com', 'priya.shah@example.com'),
(98, 'priya.shah@example.com', 'priya.shah@example.com'),
(99, 'priya.shah@example.com', 'priya.shah@example.com'),
(100, 'priya_shah', 'priya.shah@example.com'),
(101, 'priya_shah', 'priya.shah@example.com'),
(102, 'priya_shah', 'priya.shah@example.com'),
(103, 'priya_shah_personal', 'priya.shah@example.com'),
(104, 'priya_shah_personal', NULL),
(105, 'james.carter@example.com', 'james.carter@example.com'),
(106, 'james.carter@example.com', 'james.carter@example.com'),
(107, 'james.carter@example.com', 'james.carter@example.com'),
(108, 'james_carter', 'james.carter@example.com'),
(109, 'james_carter', 'james.carter@example.com'),
(110, 'james_carter', 'james.carter@example.com'),
(111, 'james_carter_personal', 'james.carter@example.com'),
(112, 'james_carter_personal', NULL),
(113, 'leila.hassan@example.com', 'leila.hassan@example.com'),
(114, 'leila.hassan@example.com', 'leila.hassan@example.com'),
(115, 'leila.hassan@example.com', 'leila.hassan@example.com'),
(116, 'leila_hassan', 'leila.hassan@example.com'),
(117, 'leila_hassan', 'leila.hassan@example.com'),
(118, 'leila_hassan', 'leila.hassan@example.com'),
(119, 'leila_hassan_personal', 'leila.hassan@example.com'),
(120, 'leila_hassan_personal', NULL),
(121, 'benjamin.lee@example.com', 'benjamin.lee@example.com'),
(122, 'benjamin.lee@example.com', 'benjamin.lee@example.com'),
(123, 'benjamin.lee@example.com', 'benjamin.lee@example.com'),
(124, 'benjamin_lee', 'benjamin.lee@example.com'),
(125, 'benjamin_lee', 'benjamin.lee@example.com'),
(126, 'benjamin_lee', 'benjamin.lee@example.com'),
(127, 'benjamin_lee_personal', 'benjamin.lee@example.com'),
(128, 'benjamin_lee_personal', NULL),
(129, 'elena.petrova@example.com', 'elena.petrova@example.com'),
(130, 'elena.petrova@example.com', 'elena.petrova@example.com'),
(131, 'elena.petrova@example.com', 'elena.petrova@example.com'),
(132, 'elena_petrova', 'elena.petrova@example.com'),
(133, 'elena_petrova', 'elena.petrova@example.com'),
(134, 'elena_petrova', 'elena.petrova@example.com'),
(135, 'elena_petrova_personal', 'elena.petrova@example.com'),
(136, 'elena_petrova_personal', NULL),
(137, 'henry.adams@example.com', 'henry.adams@example.com'),
(138, 'henry.adams@example.com', 'henry.adams@example.com'),
(139, 'henry.adams@example.com', 'henry.adams@example.com'),
(140, 'henry_adams', 'henry.adams@example.com'),
(141, 'henry_adams', 'henry.adams@example.com'),
(142, 'henry_adams', 'henry.adams@example.com'),
(143, 'henry_adams_personal', 'henry.adams@example.com'),
(144, 'henry_adams_personal', NULL),
(145, 'zoe.thompson@example.com', 'zoe.thompson@example.com'),
(146, 'zoe.thompson@example.com', 'zoe.thompson@example.com'),
(147, 'zoe.thompson@example.com', 'zoe.thompson@example.com'),
(148, 'zoe_thompson', 'zoe.thompson@example.com'),
(149, 'zoe_thompson', 'zoe.thompson@example.com'),
(150, 'zoe_thompson', 'zoe.thompson@example.com'),
(151, 'zoe_thompson_personal', 'zoe.thompson@example.com'),
(152, 'zoe_thompson_personal', NULL),
(153, 'gabriel.silva@example.com', 'gabriel.silva@example.com'),
(154, 'gabriel.silva@example.com', 'gabriel.silva@example.com'),
(155, 'gabriel.silva@example.com', 'gabriel.silva@example.com'),
(156, 'gabriel_silva', 'gabriel.silva@example.com'),
(157, 'gabriel_silva', 'gabriel.silva@example.com'),
(158, 'gabriel_silva', 'gabriel.silva@example.com'),
(159, 'gabriel_silva_personal', 'gabriel.silva@example.com'),
(160, 'gabriel_silva_personal', NULL);

--
-- Indexes for dumped tables
--

--
-- Indexes for table `category`
--
ALTER TABLE `category`
  ADD PRIMARY KEY (`category_id`);

--
-- Indexes for table `credential`
--
ALTER TABLE `credential`
  ADD PRIMARY KEY (`cred_id`),
  ADD UNIQUE KEY `username_id` (`username_id`),
  ADD KEY `fk_credential_user` (`user_id`),
  ADD KEY `fk_credential_site` (`site_id`);

--
-- Indexes for table `credentialsecurityquestion`
--
ALTER TABLE `credentialsecurityquestion`
  ADD PRIMARY KEY (`sq_id`,`cred_id`),
  ADD KEY `fk_credential_question_credential` (`cred_id`);

--
-- Indexes for table `loginhistory`
--
ALTER TABLE `loginhistory`
  ADD PRIMARY KEY (`user_id`,`login_time`);

--
-- Indexes for table `mastersecurityquestion`
--
ALTER TABLE `mastersecurityquestion`
  ADD PRIMARY KEY (`sq_id`,`user_id`),
  ADD KEY `fk_master_question_user` (`user_id`);

--
-- Indexes for table `passwordhistory`
--
ALTER TABLE `passwordhistory`
  ADD PRIMARY KEY (`cred_id`,`date_changed`);

--
-- Indexes for table `securityquestion`
--
ALTER TABLE `securityquestion`
  ADD PRIMARY KEY (`sq_id`);

--
-- Indexes for table `site`
--
ALTER TABLE `site`
  ADD PRIMARY KEY (`site_id`),
  ADD KEY `fk_site_category` (`category_id`);

--
-- Indexes for table `user`
--
ALTER TABLE `user`
  ADD PRIMARY KEY (`user_id`),
  ADD UNIQUE KEY `username` (`username`);

--
-- Indexes for table `username`
--
ALTER TABLE `username`
  ADD PRIMARY KEY (`username_id`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `category`
--
ALTER TABLE `category`
  MODIFY `category_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=9;

--
-- AUTO_INCREMENT for table `credential`
--
ALTER TABLE `credential`
  MODIFY `cred_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=163;

--
-- AUTO_INCREMENT for table `securityquestion`
--
ALTER TABLE `securityquestion`
  MODIFY `sq_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=339;

--
-- AUTO_INCREMENT for table `site`
--
ALTER TABLE `site`
  MODIFY `site_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=41;

--
-- AUTO_INCREMENT for table `user`
--
ALTER TABLE `user`
  MODIFY `user_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=22;

--
-- AUTO_INCREMENT for table `username`
--
ALTER TABLE `username`
  MODIFY `username_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=163;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `credential`
--
ALTER TABLE `credential`
  ADD CONSTRAINT `fk_credential_site` FOREIGN KEY (`site_id`) REFERENCES `site` (`site_id`),
  ADD CONSTRAINT `fk_credential_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`),
  ADD CONSTRAINT `fk_credential_username` FOREIGN KEY (`username_id`) REFERENCES `username` (`username_id`);

--
-- Constraints for table `credentialsecurityquestion`
--
ALTER TABLE `credentialsecurityquestion`
  ADD CONSTRAINT `fk_credential_question_credential` FOREIGN KEY (`cred_id`) REFERENCES `credential` (`cred_id`),
  ADD CONSTRAINT `fk_credential_question_security_question` FOREIGN KEY (`sq_id`) REFERENCES `securityquestion` (`sq_id`);

--
-- Constraints for table `loginhistory`
--
ALTER TABLE `loginhistory`
  ADD CONSTRAINT `fk_login_history_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`);

--
-- Constraints for table `mastersecurityquestion`
--
ALTER TABLE `mastersecurityquestion`
  ADD CONSTRAINT `fk_master_question_security_question` FOREIGN KEY (`sq_id`) REFERENCES `securityquestion` (`sq_id`),
  ADD CONSTRAINT `fk_master_question_user` FOREIGN KEY (`user_id`) REFERENCES `user` (`user_id`);

--
-- Constraints for table `passwordhistory`
--
ALTER TABLE `passwordhistory`
  ADD CONSTRAINT `fk_password_history_credential` FOREIGN KEY (`cred_id`) REFERENCES `credential` (`cred_id`);

--
-- Constraints for table `site`
--
ALTER TABLE `site`
  ADD CONSTRAINT `fk_site_category` FOREIGN KEY (`category_id`) REFERENCES `category` (`category_id`);
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
