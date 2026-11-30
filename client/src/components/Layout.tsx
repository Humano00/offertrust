import React from 'react';
import { useLocation } from 'react-router-dom';
import { AuthModal } from './AuthModal';
import { PublicLayout } from './PublicLayout';
import { WorkspaceLayout } from './WorkspaceLayout';

const PUBLIC_MARKETING_ROUTES = new Set(['/', '/security', '/privacy', '/terms']);

export function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const isPublicMarketing = PUBLIC_MARKETING_ROUTES.has(location.pathname);

  return (
    <>
      {isPublicMarketing ? (
        <PublicLayout>{children}</PublicLayout>
      ) : (
        <WorkspaceLayout>{children}</WorkspaceLayout>
      )}
      <AuthModal />
    </>
  );
}
