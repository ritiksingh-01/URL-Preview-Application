import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../hooks/useAuth";
import { createSavedUrl, deleteSavedUrl, getSavedUrls, fetchLivePreview } from "../services/url.api";
import "../auth.form.scss";
import "../home.scss";

function normalizeUrl(inputUrl) {
  const trimmedUrl = inputUrl.trim();

  if (!trimmedUrl) {
    return "";
  }

  try {
    return new URL(trimmedUrl).toString();
  } catch (err) {
    try {
      return new URL(`https://${trimmedUrl}`).toString();
    } catch (fallbackError) {
      return "";
    }
  }
}

function getSavedUrlId(savedUrl) {
  return savedUrl?._id || savedUrl?.id || "";
}

const getPreviewImageSrc = (previewUrl) => {
  if (!previewUrl) return "";
  if (previewUrl.startsWith("data:") || previewUrl.startsWith("http://") || previewUrl.startsWith("https://")) {
    return previewUrl;
  }
  if (previewUrl.startsWith("/uploads/") || previewUrl.startsWith("uploads/")) {
    const cleanPath = previewUrl.startsWith("/") ? previewUrl : `/${previewUrl}`;
    const baseUrl = (import.meta.env.VITE_API_URL || "http://localhost:3000").replace(/\/+$/, "");
    return `${baseUrl}${cleanPath}`;
  }
  return previewUrl;
};

const Home = () => {
  const { user, loading, handleLogout } = useAuth();
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [savedUrls, setSavedUrls] = useState([]);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingUrlId, setDeletingUrlId] = useState("");
  const [activePreview, setActivePreview] = useState(null);
  const [failedImages, setFailedImages] = useState({});

  const handleImageError = (key) => {
    setFailedImages((prev) => ({ ...prev, [key]: true }));
  };

  useEffect(() => {
    const loadSavedUrls = async () => {
      if (!user) {
        setSavedUrls([]);
        return;
      }

      try {
        const data = await getSavedUrls();
        setSavedUrls(data.savedUrls ?? []);
      } catch (err) {
        console.log(err);
        setError("Unable to load saved URLs right now.");
      }
    };

    loadSavedUrls();
  }, [user]);

  const clearUrlInput = () => {
    setUrl("");
    setError("");
    setActivePreview(null);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError("");

    if (!url.trim()) {
      setError("Please enter a website URL.");
      return;
    }

    setIsSubmitting(true);
    try {
      const normalizedUrl = normalizeUrl(url);
      const data = await createSavedUrl({ url: normalizedUrl || url });
      setSavedUrls((currentUrls) => [data.savedUrl, ...currentUrls]);
      setActivePreview(data.savedUrl);
      setUrl("");
    } catch (submitError) {
      setError(submitError?.response?.data?.message || "Unable to save this URL.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutClick = async () => {
    await handleLogout();
    navigate("/login");
  };

  const handleDeleteSavedUrl = async (savedUrlId) => {
    setError("");
    setDeletingUrlId(savedUrlId);
    const previousUrls = savedUrls;
    setSavedUrls((currentUrls) => currentUrls.filter((savedUrl) => getSavedUrlId(savedUrl) !== savedUrlId));

    try {
      await deleteSavedUrl(savedUrlId);
    } catch (deleteError) {
      setSavedUrls(previousUrls);
      setError(deleteError?.response?.data?.message || "Unable to delete this URL.");
    } finally {
      setDeletingUrlId("");
    }
  };

  if (loading) {
    return (
      <main className="home-shell">
        <div className="dashboard loading-state">Loading your workspace...</div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="home-shell auth-landing">
        <div className="dashboard hero-card">
          <p className="eyebrow">URL Preview App</p>
          <h1>Save website previews after login.</h1>
          <p>
            Register or log in to store website links and keep their preview images in one place.
          </p>
          <div className="hero-actions">
            <Link className="button primary-button" to="/login">
              Login
            </Link>
            <Link className="button secondary-button" to="/register">
              Create account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="home-shell">
      <section className="dashboard">
        <header className="dashboard-header">
          <div>
            <p className="eyebrow">Welcome back</p>
            <h1>{user.username}'s URL preview dashboard</h1>
            <p>Submit a website link, preview it, and keep it saved for later.</p>
          </div>
          <button className="button secondary-button" onClick={handleLogoutClick} type="button">
            Logout
          </button>
        </header>

        <form className="url-form" onSubmit={handleSubmit}>
          <label htmlFor="website-url">Website URL</label>
          <div className="url-form-row">
            <input
              id="website-url"
              name="website-url"
              placeholder="https://example.com"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setActivePreview(null);
              }}
            />
            {url ? (
              <button className="button secondary-button" type="button" onClick={clearUrlInput}>
                Clear
              </button>
            ) : null}
            <button className="button primary-button" type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Generating Preview..." : "Preview & Save"}
            </button>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </form>

        <section className="preview-panel">
          <div className="section-heading">
            <h2>Live preview</h2>
            <p>This is the preview for your generated URL.</p>
          </div>
          {activePreview ? (
            <div className="preview-card">
              {(activePreview.previewType === "screenshot" || activePreview.type === "screenshot") && (
                !failedImages["active_preview"] && getPreviewImageSrc(activePreview.previewUrl) ? (
                  <img
                    src={getPreviewImageSrc(activePreview.previewUrl)}
                    title="Website preview"
                    alt="Website preview"
                    onError={() => handleImageError("active_preview")}
                  />
                ) : (
                  <div className="fallback-preview">
                    <div className="metadata-header">
                      {activePreview.favicon ? (
                        <img
                          src={getPreviewImageSrc(activePreview.favicon)}
                          alt="Favicon"
                          className="metadata-favicon"
                          onError={(e) => { e.target.style.display = 'none'; }}
                        />
                      ) : (
                        <div className="fallback-favicon-placeholder">🌐</div>
                      )}
                      <span className="metadata-hostname">{activePreview.hostname || activePreview.url}</span>
                    </div>
                    <h3 className="fallback-title">{activePreview.title || activePreview.hostname || activePreview.url}</h3>
                    {activePreview.description && <p className="fallback-message">{activePreview.description}</p>}
                    <a href={activePreview.url} target="_blank" rel="noopener noreferrer" className="button primary-button fallback-button">
                      Open Website
                    </a>
                  </div>
                )
              )}
              {(activePreview.previewType === "metadata" || activePreview.type === "metadata") && (
                <div className="metadata-preview">
                  <div className="metadata-header">
                    {activePreview.favicon && (
                      <img
                        src={getPreviewImageSrc(activePreview.favicon)}
                        alt="Favicon"
                        className="metadata-favicon"
                        onError={(e) => { e.target.style.display = 'none'; }}
                      />
                    )}
                    <span className="metadata-hostname">{activePreview.hostname}</span>
                  </div>
                  <h3 className="metadata-title">{activePreview.title || activePreview.hostname}</h3>
                  {activePreview.description && (
                    <p className="metadata-description">{activePreview.description}</p>
                  )}
                  {activePreview.image && (
                    <img
                      src={getPreviewImageSrc(activePreview.image)}
                      alt={activePreview.title}
                      className="metadata-image"
                      onError={(e) => { e.target.style.display = 'none'; }}
                    />
                  )}
                </div>
              )}
              {(activePreview.previewType === "fallback" || activePreview.type === "fallback") && (
                <div className="fallback-preview">
                  <div className="metadata-header">
                    {activePreview.favicon ? (
                      <img
                        src={getPreviewImageSrc(activePreview.favicon)}
                        alt="Favicon"
                        className="metadata-favicon"
                        onError={(e) => { e.target.style.display = 'none'; }}
                      />
                    ) : (
                      <div className="fallback-favicon-placeholder">🌐</div>
                    )}
                    <span className="metadata-hostname">{activePreview.hostname}</span>
                  </div>
                  <h3 className="fallback-title">{activePreview.title || activePreview.hostname}</h3>
                  <p className="fallback-message">Website preview is restricted by the target website.</p>
                  <a href={activePreview.url} target="_blank" rel="noopener noreferrer" className="button primary-button fallback-button">
                    Open Website
                  </a>
                </div>
              )}
            </div>
          ) : (
            <div className="empty-state">
              Enter a valid website URL and click 'Preview & Save' to generate a preview.
            </div>
          )}
        </section>

        <section className="saved-section">
          <div className="section-heading">
            <h2>Saved URLs</h2>
            <p>Previously submitted links appear here automatically after login.</p>
          </div>

          {savedUrls.length === 0 ? (
            <div className="empty-state">No saved URLs yet. Add your first link above.</div>
          ) : (
            <div className="saved-grid">
              {savedUrls.map((savedUrl) => {
                const type = savedUrl.previewType || "screenshot";
                const absolutePreviewUrl = getPreviewImageSrc(savedUrl.previewUrl);
                const absoluteFavicon = getPreviewImageSrc(savedUrl.favicon);
                const absoluteMetadataImage = getPreviewImageSrc(savedUrl.image);

                return (
                  <article className="saved-card" key={getSavedUrlId(savedUrl)}>
                    <button
                      className="saved-card-close-button"
                      type="button"
                      onClick={() => handleDeleteSavedUrl(getSavedUrlId(savedUrl))}
                      disabled={deletingUrlId === getSavedUrlId(savedUrl)}
                      aria-label={`Delete saved URL ${savedUrl.url}`}
                      title="Delete saved URL"
                    >
                      {deletingUrlId === getSavedUrlId(savedUrl) ? "..." : "×"}
                    </button>

                    {type === "screenshot" && (
                      !failedImages[getSavedUrlId(savedUrl)] && absolutePreviewUrl ? (
                        <>
                          <a href={savedUrl.url} target="_blank" rel="noopener noreferrer">
                            {savedUrl.url}
                          </a>
                          <img
                            src={absolutePreviewUrl}
                            title={`Preview of ${savedUrl.url}`}
                            alt={`Preview of ${savedUrl.url}`}
                            onError={() => handleImageError(getSavedUrlId(savedUrl))}
                          />
                        </>
                      ) : (
                        <div className="fallback-preview">
                          <div className="metadata-header">
                            {absoluteFavicon ? (
                              <img
                                src={absoluteFavicon}
                                alt="Favicon"
                                className="metadata-favicon"
                                onError={(e) => { e.target.style.display = 'none'; }}
                              />
                            ) : (
                              <div className="fallback-favicon-placeholder">🌐</div>
                            )}
                            <span className="metadata-hostname">{savedUrl.hostname || savedUrl.url}</span>
                          </div>
                          <h3 className="fallback-title">{savedUrl.title || savedUrl.hostname || savedUrl.url}</h3>
                          {savedUrl.description && <p className="fallback-message">{savedUrl.description}</p>}
                          <a href={savedUrl.url} target="_blank" rel="noopener noreferrer" className="button primary-button fallback-button">
                            Open Website
                          </a>
                        </div>
                      )
                    )}

                    {type === "metadata" && (
                      <div className="metadata-preview">
                        <a href={savedUrl.url} target="_blank" rel="noopener noreferrer" className="metadata-link">
                          <div className="metadata-header">
                            {absoluteFavicon && (
                              <img
                                src={absoluteFavicon}
                                alt="Favicon"
                                className="metadata-favicon"
                                onError={(e) => { e.target.style.display = 'none'; }}
                              />
                            )}
                            <span className="metadata-hostname">{savedUrl.hostname}</span>
                          </div>
                          <h3 className="metadata-title">{savedUrl.title || savedUrl.hostname}</h3>
                          {savedUrl.description && (
                            <p className="metadata-description">{savedUrl.description}</p>
                          )}
                          {absoluteMetadataImage && (
                            <img
                              src={absoluteMetadataImage}
                              alt={savedUrl.title}
                              className="metadata-image"
                              onError={(e) => { e.target.style.display = 'none'; }}
                            />
                          )}
                        </a>
                      </div>
                    )}

                    {type === "fallback" && (
                      <div className="fallback-preview">
                        <div className="metadata-header">
                          {absoluteFavicon ? (
                            <img
                              src={absoluteFavicon}
                              alt="Favicon"
                              className="metadata-favicon"
                              onError={(e) => { e.target.style.display = 'none'; }}
                            />
                          ) : (
                            <div className="fallback-favicon-placeholder">🌐</div>
                          )}
                          <span className="metadata-hostname">{savedUrl.hostname}</span>
                        </div>
                        <h3 className="fallback-title">{savedUrl.title || savedUrl.hostname}</h3>
                        <p className="fallback-message">Website preview is restricted by the target website.</p>
                        <a href={savedUrl.url} target="_blank" rel="noopener noreferrer" className="button primary-button fallback-button">
                          Open Website
                        </a>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </section>
    </main>
  );
};

export default Home;