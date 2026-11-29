import { useMutation, useQuery } from '@tanstack/react-query';
import { PageHeading } from '../components/common';

export function Updates() {
  const installed = useQuery({
    queryKey: ['desktop-version'],
    queryFn: () => window.desktop.info(),
  });
  const check = useQuery({
    queryKey: ['desktop-release'],
    queryFn: () => window.desktop.checkRelease(),
    retry: false,
  });
  const download = useMutation({
    mutationFn: (version: string) => window.desktop.downloadRelease(version),
  });
  const release = check.data;
  return (
    <>
      <PageHeading
        title="Updates"
        description={`Installed version ${installed.data?.version ?? '...'}`}
        action={
          <button
            className="btn secondary"
            disabled={check.isFetching || download.isPending}
            onClick={() => void check.refetch()}
          >
            {check.isFetching ? 'Checking...' : 'Check for updates'}
          </button>
        }
      />
      <section className="panel release-panel" aria-label="Release status">
        {check.isError ? (
          <p role="alert">
            Could not check GitHub Releases. Check your internet connection and try again.
          </p>
        ) : release ? (
          <>
            <h2>
              {release.newer ? `Version ${release.version} is available` : 'AgriPOS is up to date'}
            </h2>
            {release.notes && <p style={{ whiteSpace: 'pre-wrap' }}>{release.notes}</p>}
            {release.newer &&
              (release.downloadable ? (
                <button
                  className="btn"
                  disabled={download.isPending || check.isFetching}
                  onClick={() => download.mutate(release.version)}
                >
                  {download.isPending ? 'Downloading installer...' : 'Download Windows installer'}
                </button>
              ) : (
                <p>A verified Windows installer is not available for this release yet.</p>
              ))}
          </>
        ) : (
          <p role="status">
            {check.isSuccess
              ? 'No published release is available yet.'
              : 'Checking for a release...'}
          </p>
        )}
        {download.isError && <p role="alert">Download failed. Check for updates and try again.</p>}
        {download.isSuccess && (
          <p role="status">
            Installer saved to {download.data}. Finish any open sale, close AgriPOS, then run the
            installer.
          </p>
        )}
      </section>
    </>
  );
}
