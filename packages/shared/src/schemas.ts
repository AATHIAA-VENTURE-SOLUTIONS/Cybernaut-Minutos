import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  EMPLOYMENT_TYPES,
  LEAVE_STATUSES,
  ONBOARDING_STATUSES,
  PROJECT_STATUSES,
  ROLE_CODES,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TICKET_STATUSES,
} from './constants.js';

export const uuidSchema = z.string().uuid();

// Auth
export const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
  mfaCode: z.string().trim().regex(/^\d{6}$/).optional(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email().max(255),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(16).max(256),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{8,}$/, {
      message: 'Password must include uppercase, lowercase, number, and special character.',
    }),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z
    .string()
    .min(8)
    .max(128)
    .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{8,}$/, {
      message: 'Password must include uppercase, lowercase, number, and special character.',
    }),
});

export const verifyMfaSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter a 6-digit authenticator code.'),
});

// Organizations & Governance
export const createOrganizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(80)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only.'),
  timezone: z.string().trim().min(2).max(64).default('UTC'),
  isActive: z.boolean().optional(),
});

export const updateOrganizationSchema = createOrganizationSchema.partial();

export const updateRolePermissionsSchema = z.object({
  permissionCodes: z.array(z.string().min(2).max(100)).min(1),
});

export const upsertSystemSettingSchema = z.object({
  key: z.string().trim().min(2).max(100),
  value: z.unknown(),
  description: z.string().trim().max(300).optional(),
  organizationId: uuidSchema.nullable().optional(),
});

// Users & Roles
export const createUserSchema = z.object({
  email: z.string().trim().email().max(255),
  fullName: z.string().trim().min(2).max(120),
  password: z
    .string()
    .min(8)
    .max(128)
    .regex(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{8,}$/),
  roleCodes: z.array(z.enum(ROLE_CODES)).min(1),
  organizationId: uuidSchema.optional(),
  departmentId: uuidSchema.nullable().optional(),
  designationId: uuidSchema.nullable().optional(),
  managerEmployeeId: uuidSchema.nullable().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('FULL_TIME'),
  employeeCode: z.string().trim().min(2).max(32).optional(),
  joinDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
});

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  status: z.enum(ACCOUNT_STATUSES).optional(),
  organizationId: uuidSchema.optional(),
});

export const assignUserRolesSchema = z.object({
  roleCodes: z.array(z.enum(ROLE_CODES)).min(1),
});

// Departments, Designations, Events
export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  description: z.string().trim().max(500).optional(),
  headEmployeeId: uuidSchema.nullable().optional(),
});

export const updateDepartmentSchema = createDepartmentSchema.partial();

export const createDesignationSchema = z.object({
  title: z.string().trim().min(2).max(100),
  level: z.number().int().min(1).max(20).default(1),
  description: z.string().trim().max(500).optional(),
});

export const updateDesignationSchema = createDesignationSchema.partial();

export const createCompanyEventSchema = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(2000).optional(),
  eventDate: z.string().datetime({ offset: true }),
  endDate: z.string().datetime({ offset: true }).optional(),
  location: z.string().trim().max(200).optional(),
  isAllDay: z.boolean().default(false),
});

export const updateCompanyEventSchema = createCompanyEventSchema.partial();

// Employees & Self Profile
export const createEmployeeSchema = z.object({
  userId: uuidSchema,
  employeeCode: z.string().trim().min(2).max(32),
  departmentId: uuidSchema.nullable().optional(),
  designationId: uuidSchema.nullable().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('FULL_TIME'),
  onboardingStatus: z.enum(ONBOARDING_STATUSES).default('PENDING'),
  joinDate: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  managerEmployeeId: uuidSchema.nullable().optional(),
  phone: z.string().trim().max(32).optional(),
  address: z.string().trim().max(400).optional(),
  emergencyContact: z.string().trim().max(200).optional(),
  bio: z.string().trim().max(1000).optional(),
  skills: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
});

export const updateEmployeeSchema = z.object({
  departmentId: uuidSchema.nullable().optional(),
  designationId: uuidSchema.nullable().optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  onboardingStatus: z.enum(ONBOARDING_STATUSES).optional(),
  employmentStatus: z.enum(['ACTIVE', 'ON_LEAVE', 'TERMINATED', 'COMPLETED']).optional(),
  managerEmployeeId: uuidSchema.nullable().optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  emergencyContact: z.string().trim().max(200).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
  internshipEndDate: z.string().datetime({ offset: true }).nullable().optional(),
  mentorEmployeeId: uuidSchema.nullable().optional(),
});

export const updateOwnProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  address: z.string().trim().max(400).nullable().optional(),
  emergencyContact: z.string().trim().max(200).nullable().optional(),
  bio: z.string().trim().max(1000).nullable().optional(),
  skills: z.array(z.string().trim().min(1).max(50)).max(25).optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
});

// Projects & Milestones
export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(140),
  code: z.string().trim().min(2).max(24).toUpperCase(),
  description: z.string().trim().max(2000).optional(),
  departmentId: uuidSchema.nullable().optional(),
  managerEmployeeId: uuidSchema.nullable().optional(),
  status: z.enum(PROJECT_STATUSES).default('PLANNED'),
  startDate: z.string().datetime({ offset: true }).nullable().optional(),
  endDate: z.string().datetime({ offset: true }).nullable().optional(),
});

export const updateProjectSchema = createProjectSchema.partial();

export const addProjectMemberSchema = z.object({
  employeeId: uuidSchema,
  projectRole: z.enum(['LEAD', 'MEMBER', 'INTERN', 'OBSERVER']).default('MEMBER'),
});

export const createMilestoneSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(1000).optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
  status: z.enum(['PLANNED', 'IN_PROGRESS', 'COMPLETED']).default('PLANNED'),
});

export const updateMilestoneSchema = createMilestoneSchema.partial();

// Tasks
export const createTaskSchema = z.object({
  projectId: uuidSchema,
  milestoneId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(180),
  description: z.string().trim().max(4000).optional(),
  priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
  assigneeEmployeeIds: z.array(uuidSchema).max(20).optional(),
});

export const updateTaskSchema = z.object({
  milestoneId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(180).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  status: z.enum(TASK_STATUSES).optional(),
  dueDate: z.string().datetime({ offset: true }).nullable().optional(),
  assigneeEmployeeIds: z.array(uuidSchema).max(20).optional(),
});

export const submitTaskSchema = z.object({
  note: z.string().trim().max(1000).optional(),
});

export const reviewTaskSchema = z.object({
  decision: z.enum(['APPROVED', 'CHANGES_REQUESTED', 'COMPLETED']),
  comment: z.string().trim().min(1).max(1500),
});

export const createTaskCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

// Attendance
export const checkInOutSchema = z.object({
  notes: z.string().trim().max(500).optional(),
});

export const attendanceCorrectionRequestSchema = z.object({
  attendanceRecordId: uuidSchema.optional(),
  attendanceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  requestedCheckIn: z.string().datetime({ offset: true }).optional(),
  requestedCheckOut: z.string().datetime({ offset: true }).optional(),
  reason: z.string().trim().min(5).max(1000),
});

export const attendanceCorrectionReviewSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(1000).optional(),
});

// Leave
export const createLeaveTypeSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().min(2).max(20).toUpperCase(),
  defaultDaysPerYear: z.number().min(0).max(365),
  isPaid: z.boolean().default(true),
  description: z.string().trim().max(500).optional(),
});

export const adjustLeaveBalanceSchema = z.object({
  employeeId: uuidSchema,
  leaveTypeId: uuidSchema,
  year: z.number().int().min(2020).max(2100),
  allocatedDays: z.number().min(0).max(365),
});

export const createLeaveRequestSchema = z.object({
  leaveTypeId: uuidSchema,
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().trim().min(3).max(1000),
});

export const reviewLeaveRequestSchema = z.object({
  comment: z.string().trim().max(1000).optional(),
});

// Payroll & Salary Slips (no floats, decimal strings validated cleanly)
const decimalStringSchema = z
  .union([z.string(), z.number()])
  .transform((val) => String(val).trim())
  .refine((val) => /^\d+(\.\d{1,2})?$/.test(val), {
    message: 'Monetary value must be a non-negative decimal with up to 2 decimal places.',
  });

export const upsertSalaryStructureSchema = z.object({
  employeeId: uuidSchema,
  currency: z.string().trim().min(3).max(3).toUpperCase().default('USD'),
  basePay: decimalStringSchema,
  allowances: decimalStringSchema.default('0.00'),
  deductions: decimalStringSchema.default('0.00'),
  effectiveFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const createSalaryRecordSchema = z.object({
  employeeId: uuidSchema,
  payPeriodMonth: z.number().int().min(1).max(12),
  payPeriodYear: z.number().int().min(2020).max(2100),
  currency: z.string().trim().min(3).max(3).toUpperCase().default('USD'),
  grossAmount: decimalStringSchema,
  deductionsAmount: decimalStringSchema.default('0.00'),
  netAmount: decimalStringSchema,
  status: z.enum(['ISSUED', 'PAID']).default('ISSUED'),
  notes: z.string().trim().max(500).optional(),
});

// Announcements & Discussions
export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(2).max(180),
  content: z.string().trim().min(2).max(5000),
  priority: z.enum(['NORMAL', 'IMPORTANT', 'URGENT']).default('NORMAL'),
  publishAt: z.string().datetime({ offset: true }).optional(),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
  targetAll: z.boolean().default(true),
  targetRoleCodes: z.array(z.enum(ROLE_CODES)).optional(),
  targetDepartmentIds: z.array(uuidSchema).optional(),
});

export const updateAnnouncementSchema = createAnnouncementSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const createDiscussionThreadSchema = z.object({
  projectId: uuidSchema.nullable().optional(),
  title: z.string().trim().min(2).max(180),
  initialPost: z.string().trim().min(1).max(4000),
});

export const createDiscussionPostSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  mentionedEmployeeIds: z.array(uuidSchema).max(20).optional(),
});

// Support Tickets
export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(3).max(180),
  category: z.enum(['IT_ACCESS', 'HR_PAYROLL', 'PROJECT_OPS', 'FACILITIES', 'OTHER']).default('OTHER'),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  description: z.string().trim().min(5).max(3000),
});

export const updateSupportTicketSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  assignedToUserId: uuidSchema.nullable().optional(),
  escalateToSuperAdmin: z.boolean().optional(),
});

export const createSupportCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  isInternal: z.boolean().optional(),
});

// Notifications
export const updateNotificationPreferencesSchema = z.object({
  taskAssignments: z.boolean().optional(),
  taskReviews: z.boolean().optional(),
  leaveDecisions: z.boolean().optional(),
  announcements: z.boolean().optional(),
  discussions: z.boolean().optional(),
  supportUpdates: z.boolean().optional(),
});

// Intern Progress / Mentor Feedback / Learning Resources
export const createInternFeedbackSchema = z.object({
  internEmployeeId: uuidSchema,
  projectId: uuidSchema.nullable().optional(),
  rating: z.number().int().min(1).max(5).optional(),
  milestoneNote: z.string().trim().min(2).max(200),
  feedback: z.string().trim().min(5).max(2000),
});

export const createLearningResourceSchema = z.object({
  title: z.string().trim().min(2).max(160),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().max(1000).optional(),
  resourceUrl: z.string().trim().url().max(500),
});

export const LEAVE_STATUS_FILTER = z.enum(LEAVE_STATUSES);
