import axios from "axios";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8000";

const api = axios.create({
  baseURL: API_URL,
  headers: { "Content-Type": "application/json" },
});

export function setAuthToken(token) {
  if (token) {
    api.defaults.headers.common.Authorization = `Basic ${token}`;
  } else {
    delete api.defaults.headers.common.Authorization;
  }
}

// bootstrap token from localStorage
const saved = localStorage.getItem("auth_basic");
if (saved) {
  setAuthToken(saved);
}

export async function register(username, password) {
  const { data } = await api.post("/auth/register", { username, password });
  return data;
}

export async function fetchTransactions({
  limit = 20,
  offset = 0,
  search = "",
  category = "",
  sort_by = "date",
  sort_dir = "desc",
} = {}) {
  const params = { limit, offset, sort_by, sort_dir };
  if (search) params.search = search;
  if (category) params.category = category;
  const { data } = await api.get("/transactions", { params });
  return data;
}

export async function fetchAnalytics() {
  const { data } = await api.get("/analytics/categories");
  return data;
}

export async function fetchForecast(horizon = 30, model = "moving_average", startDate) {
  const params = { horizon, models: model };
  if (startDate) params.start_date = startDate;
  const { data } = await api.get("/forecast", { params });
  return data;
}

export async function exportForecastCsv({ horizon = 30, model = "moving_average", startDate } = {}) {
  const params = { horizon, models: model };
  if (startDate) params.start_date = startDate;
  const { data } = await api.get("/forecast/export", {
    params,
    responseType: "blob",
  });
  return data;
}

export async function fetchAlerts() {
  const { data } = await api.get("/alerts/feed");
  return data;
}

export async function submitLabel(id, category) {
  const { data } = await api.post(`/transactions/${id}/label`, { category });
  return data;
}

export async function importTransactions(file, fileType = "csv") {
  const form = new FormData();
  form.append("file", file);
  form.append("file_type", fileType);
  const { data } = await api.post("/transactions/import", form, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return data;
}

export async function exportTransactions(params = {}) {
  const { data } = await api.get("/transactions/export", {
    params,
    responseType: "blob",
  });
  return data;
}

export async function predictTransactions(model = "catboost", config = {}) {
  const { data } = await api.post("/transactions/categorize/batch", {
    model,
    config,
  });
  return data;
}

export async function clearPredictions() {
  const { data } = await api.post("/transactions/categorize/clear");
  return data;
}

export async function fetchCategories() {
  const { data } = await api.get("/transactions/categories");
  return data.categories || [];
}

export async function fetchModelRegistry() {
  const { data } = await api.get("/transactions/models");
  return data;
}

export async function deleteAllTransactions() {
  const { data } = await api.delete("/transactions");
  return data;
}
