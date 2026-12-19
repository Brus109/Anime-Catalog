import { ExternalId } from './work';

export interface WorkReview {
    id: string;
    externalId: ExternalId;
    body: string;
    containsSpoilers: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface SaveWorkReviewInput {
    body: string;
    containsSpoilers: boolean;
}
