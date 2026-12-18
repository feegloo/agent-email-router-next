#!/usr/bin/env bash
# Run once as an authorized Google Cloud project administrator. No user SMTP password is used here.
set -euo pipefail
PROJECT_ID=agent-email-router
REGION=europe-west1
POOL=github-email-router
PROVIDER=github
DEPLOY_ID=email-router-github
DEPLOY_SA="$DEPLOY_ID@$PROJECT_ID.iam.gserviceaccount.com"
SMTP_SECRET=email-router-gmail-smtp-password
REPO_ID=1379807078
OWNER_ID=7686877

gcloud services enable iam.googleapis.com iamcredentials.googleapis.com sts.googleapis.com secretmanager.googleapis.com --project "$PROJECT_ID"
NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
RUNTIME_SA=$(gcloud run services describe email-router --project "$PROJECT_ID" --region "$REGION" --format='value(spec.template.spec.serviceAccountName)')
test -n "$RUNTIME_SA"

if ! gcloud iam service-accounts describe "$DEPLOY_SA" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud iam service-accounts create "$DEPLOY_ID" --display-name='GitHub email-router deployer' --project "$PROJECT_ID"
fi
if ! gcloud iam workload-identity-pools describe "$POOL" --location=global --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools create "$POOL" --location=global --display-name='Email Router GitHub' --project "$PROJECT_ID"
fi
if ! gcloud iam workload-identity-pools providers describe "$PROVIDER" --workload-identity-pool="$POOL" --location=global --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" \
    --project "$PROJECT_ID" --location=global --workload-identity-pool="$POOL" \
    --display-name='GitHub main branch' --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping='google.subject=assertion.sub,attribute.repository_id=assertion.repository_id' \
    --attribute-condition="assertion.repository_owner_id=='$OWNER_ID' && assertion.repository_id=='$REPO_ID' && assertion.ref=='refs/heads/main'"
fi
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --project "$PROJECT_ID" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/attribute.repository_id/$REPO_ID"
gcloud run services add-iam-policy-binding email-router --project "$PROJECT_ID" --region "$REGION" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/run.developer
gcloud iam service-accounts add-iam-policy-binding "$RUNTIME_SA" --project "$PROJECT_ID" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/iam.serviceAccountUser
gcloud artifacts repositories add-iam-policy-binding email-router --project "$PROJECT_ID" --location "$REGION" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/artifactregistry.writer
if ! gcloud secrets describe "$SMTP_SECRET" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets create "$SMTP_SECRET" --project "$PROJECT_ID" --replication-policy=automatic
fi
gcloud secrets add-iam-policy-binding "$SMTP_SECRET" --project "$PROJECT_ID" \
  --member="serviceAccount:$DEPLOY_SA" --role=roles/secretmanager.secretVersionAdder
gcloud secrets add-iam-policy-binding "$SMTP_SECRET" --project "$PROJECT_ID" \
  --member="serviceAccount:$RUNTIME_SA" --role=roles/secretmanager.secretAccessor

GCP_PROVIDER="projects/$NUMBER/locations/global/workloadIdentityPools/$POOL/providers/$PROVIDER"
printf '\nGitHub Actions repository variables (not secrets):\nGCP_WORKLOAD_IDENTITY_PROVIDER=%s\nGCP_DEPLOY_SERVICE_ACCOUNT=%s\n' "$GCP_PROVIDER" "$DEPLOY_SA"
if command -v gh >/dev/null && gh auth status >/dev/null 2>&1; then
  gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo feegloo/agent-email-router-next --body "$GCP_PROVIDER"
  gh variable set GCP_DEPLOY_SERVICE_ACCOUNT --repo feegloo/agent-email-router-next --body "$DEPLOY_SA"
  echo 'GitHub variables saved. Run the Deploy Gmail demo (Cloud Run) workflow from main.'
else
  echo 'Add these two non-secret values in GitHub Settings > Secrets and variables > Actions > Variables.'
fi
