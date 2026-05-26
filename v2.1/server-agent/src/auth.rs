use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize, Deserialize)]
pub struct AgentCredentials {
    pub token: String,
}

/// Verify the agent token is valid by calling the relay's /api/me endpoint
pub async fn verify_token(relay_url: &str, token: &str) -> Result<String, Box<dyn std::error::Error + Send + Sync>> {
    let client = reqwest::Client::new();
    let resp = client
        .get(&format!("{}/api/me", relay_url))
        .header("Authorization", format!("Bearer {}", token))
        .send()
        .await?;

    if !resp.status().is_success() {
        let body = resp.text().await?;
        return Err(format!("Auth failed: {}", body).into());
    }

    // Parse user info to get agent ID
    #[derive(Deserialize)]
    struct UserResponse { user: UserInfo }
    #[derive(Deserialize)]
    struct UserInfo { id: String, nickname: String }

    let data: UserResponse = resp.json().await?;
    Ok(data.user.id)
}
