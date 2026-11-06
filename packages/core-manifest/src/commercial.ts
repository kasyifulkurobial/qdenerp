/**
 * Commercial Foundations (Phase 18.1a)
 * Shared contracts for Sales Teams, Shared Tags, UTM Tracking, and CRM Lost Reasons.
 */

export interface SalesTeamMemberDto {
  id: string;
  userId: string;
  userName: string;
  userEmail?: string;
  assignmentMax?: number;
  leadsAssignedMonth?: number;
  createdAt: string;
}

export interface SalesTeamDto {
  id: string;
  companyId: string;
  name: string;
  leaderId: string | null;
  leaderName?: string | null;
  invoicingTarget: string; // Serialized Decimal string, e.g. "100000000.00"
  currencyCode: string;
  sequence: number;
  isActive: boolean;
  assignmentEnabled?: boolean;
  assignmentDomain?: string | null;
  assignmentMax?: number;
  memberCount?: number;
  members?: SalesTeamMemberDto[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateSalesTeamDto {
  name: string;
  leaderId?: string | null;
  invoicingTarget?: number | string;
  sequence?: number;
  isActive?: boolean;
  assignmentEnabled?: boolean;
  assignmentDomain?: string | null;
  assignmentMax?: number;
  memberIds?: string[];
}

export interface UpdateSalesTeamDto extends Partial<CreateSalesTeamDto> {}

export interface TagDto {
  id: string;
  companyId: string;
  name: string;
  colorHex: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateTagDto {
  name: string;
  colorHex?: string | null;
}

export interface UpdateTagDto {
  name?: string;
  colorHex?: string | null;
}

export interface UtmCampaignDto {
  id: string;
  companyId: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UtmMediumDto {
  id: string;
  companyId: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UtmSourceDto {
  id: string;
  companyId: string;
  name: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateUtmDto {
  name: string;
  isActive?: boolean;
}

export interface UpdateUtmDto {
  name?: string;
  isActive?: boolean;
}

export interface CrmLostReasonDto {
  id: string;
  companyId: string;
  name: string;
  sequence: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCrmLostReasonDto {
  name: string;
  sequence?: number;
  isActive?: boolean;
}

export interface UpdateCrmLostReasonDto extends Partial<CreateCrmLostReasonDto> {}
