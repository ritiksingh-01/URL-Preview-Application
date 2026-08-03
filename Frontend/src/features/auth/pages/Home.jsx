import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useAuth } from "../hooks/useAuth";
import { createSavedUrl, deleteSavedUrl, getSavedUrls } from "../services/url.api";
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
    console.log(err)
    try {
      return new URL(`https://${trimmedUrl}`).toString();
    } catch (fallbackError) {
        console.log(fallbackError)
      return "";
    }
  }
}

function buildPreviewUrl(inputUrl) {
  const normalizedUrl = normalizeUrl(inputUrl);

  if (!normalizedUrl) {
    return "";
  }

  return `https://api.microlink.io/?url=${encodeURIComponent(normalizedUrl)}&screenshot=true&meta=false&embed=screenshot.url`;
}

function getSavedUrlId(savedUrl) {
  return savedUrl?._id || savedUrl?.id || "";
}

const Home = () => {
  const { user, loading, handleLogout } = useAuth();
  const navigate = useNavigate();
  const [url, setUrl] = useState("");
  const [savedUrls, setSavedUrls] = useState([]);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingUrlId, setDeletingUrlId] = useState("");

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
        console.log(err)
        setError("Unable to load saved URLs right now.");
      }
    };

    loadSavedUrls();
  }, [user]);

  const previewUrl = buildPreviewUrl(url);

  const clearUrlInput = () => {
    setUrl("");
    setError("");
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
      const previewUrlForSave = buildPreviewUrl(url);
      const data = await createSavedUrl({ url: normalizedUrl || url, previewUrl: previewUrlForSave });
      setSavedUrls((currentUrls) => [data.savedUrl, ...currentUrls]);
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
              onChange={(event) => setUrl(event.target.value)}
            />
            {url ? (
              <button className="button secondary-button" type="button" onClick={clearUrlInput}>
                Clear
              </button>
            ) : null}
            <button className="button primary-button" type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : "Preview & Save"}
            </button>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
        </form>

        <section className="preview-panel">
          <div className="section-heading">
            <h2>Live preview</h2>
            <p>This is the preview for the URL you are typing now.</p>
          </div>
          {previewUrl ? (
            <div className="preview-card">
              <img
                src={previewUrl}
                title="Website preview"
                alt="Website preview"
                onError={(event) => {
                  event.currentTarget.alt = "Preview image could not load for this URL.";
                }}
              />
            </div>
          ) : (
            <div className="empty-state">Enter a valid website URL to see a preview.</div>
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
              {savedUrls.map((savedUrl) => (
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
                  <a href={savedUrl.url} target="_blank" rel="noreferrer">
                    {savedUrl.url}
                  </a>
                  <img
                    src={savedUrl.previewUrl}
                    title={`Preview of ${savedUrl.url}`}
                    alt={`Preview of ${savedUrl.url}`}
                    onError={(event) => {
                      event.currentTarget.alt = "Saved preview image could not load.";
                    }}
                  />
                </article>
              ))}
            </div>
          )}
        </section>
      </section>
    </main>
  );
};

export default Home;