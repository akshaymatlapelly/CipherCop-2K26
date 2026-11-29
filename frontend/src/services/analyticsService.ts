import type {
  AnalyticsOverview,
  CrowdAnalyticsResponse,
  IncidentAnalyticsResponse,
  VehicleAnalyticsResponse,
} from "../types";
import { apiClient } from "./client";

export const analyticsService = {
  getOverview: async (): Promise<AnalyticsOverview> => {
    const { data } = await apiClient.get<AnalyticsOverview>("/analytics/overview");
    return data;
  },

  getCrowd: async (): Promise<CrowdAnalyticsResponse> => {
    const { data } = await apiClient.get<CrowdAnalyticsResponse>("/analytics/crowd");
    return data;
  },

  getVehicles: async (): Promise<VehicleAnalyticsResponse> => {
    const { data } = await apiClient.get<VehicleAnalyticsResponse>("/analytics/vehicles");
    return data;
  },

  getIncidents: async (): Promise<IncidentAnalyticsResponse> => {
    const { data } = await apiClient.get<IncidentAnalyticsResponse>("/analytics/incidents");
    return data;
  },
};
