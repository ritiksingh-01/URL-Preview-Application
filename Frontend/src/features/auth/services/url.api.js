import axios from "axios";

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || "http://localhost:3000",
  withCredentials: true,
});

export async function getSavedUrls() {
  try {
    const response = await api.get("/api/urls");
    return response.data;
  } catch (error) {
    throw error;
  }
}

export async function createSavedUrl({ url }) {
  try {
    const response = await api.post("/api/urls", { url });
    return response.data;
  } catch (error) {
    throw error;
  }
}

export async function fetchLivePreview({ url }) {
  try {
    const response = await api.post("/api/urls/preview", { url });
    return response.data;
  } catch (error) {
    throw error;
  }
}

export async function deleteSavedUrl(id) {
  try {
    const response = await api.delete(`/api/urls/${id}`);
    return response.data;
  } catch (error) {
    throw error;
  }
}