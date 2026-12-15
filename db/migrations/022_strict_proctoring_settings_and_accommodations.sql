-- Migration 022: Per-exam strict behavior proctoring settings & student accommodations
-- Does NOT modify any existing triggers.

ALTER TABLE Exams
  ADD COLUMN strict_behavior_enabled TINYINT(1) NOT NULL DEFAULT 1,
  ADD COLUMN strictness_preset ENUM('STANDARD', 'STRICT', 'VERY_STRICT', 'CUSTOM') NOT NULL DEFAULT 'STRICT',
  ADD COLUMN behavior_warning_budget INT UNSIGNED NULL,
  ADD COLUMN behavior_thresholds_json JSON NULL,
  ADD COLUMN lip_movement_mode ENUM('LIP_ONLY', 'LIP_AND_AUDIO') NOT NULL DEFAULT 'LIP_ONLY',
  ADD COLUMN live_guidance_enabled TINYINT(1) NOT NULL DEFAULT 1;

ALTER TABLE Exam_Sessions
  ADD COLUMN accommodation_mode ENUM('NONE', 'STANDARD', 'ADVISORY_ONLY') NOT NULL DEFAULT 'NONE',
  ADD COLUMN accommodation_reason VARCHAR(500) NULL;

CREATE TABLE IF NOT EXISTS Exam_Accommodations (
  id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  exam_id INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  mode ENUM('STANDARD', 'ADVISORY_ONLY') NOT NULL DEFAULT 'ADVISORY_ONLY',
  reason VARCHAR(500) NOT NULL,
  granted_by INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uq_exam_student_accommodation (exam_id, student_id),
  CONSTRAINT fk_acc_exam FOREIGN KEY (exam_id) REFERENCES Exams(id) ON DELETE CASCADE,
  CONSTRAINT fk_acc_student FOREIGN KEY (student_id) REFERENCES Users(id) ON DELETE CASCADE,
  CONSTRAINT fk_acc_granted_by FOREIGN KEY (granted_by) REFERENCES Users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
