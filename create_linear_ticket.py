import json
import urllib.request

with open('/Users/chukycheese/.config/opencode/secrets/linear.token', 'r') as f:
    token = f.read().strip()

team_id = 'ed00f13d-9095-4ea3-9797-f0d53d2a5967'

mutation_project = """
mutation CreateProject($name: String!, $teamIds: [String!]!, $description: String!) {
  projectCreate(input: {
    name: $name,
    teamIds: $teamIds,
    description: $description
  }) {
    success
    project {
      id
      name
      url
    }
  }
}
"""

vars_project = {
    'name': 'OpenParliament-AI (국회 법안 AI 브리프)',
    'teamIds': [team_id],
    'description': '국회 최신 법안을 실시간 수집·파싱하고 NVIDIA NIM AI로 자동 요약하여 제공하는 시빅테크 감시 플랫폼'
}

req = urllib.request.Request(
    'https://api.linear.app/graphql',
    data=json.dumps({'query': mutation_project, 'variables': vars_project}).encode('utf-8'),
    headers={'Authorization': token, 'Content-Type': 'application/json'}
)

try:
    with urllib.request.urlopen(req) as res:
        res_data = json.loads(res.read().decode('utf-8'))
        print('Project:', json.dumps(res_data, indent=2, ensure_ascii=False))
        project_id = res_data['data']['projectCreate']['project']['id']
except urllib.error.HTTPError as e:
    print('Error:', e.read().decode())
    exit(1)

mutation_issue = """
mutation CreateIssue($teamId: String!, $projectId: String!, $title: String!, $description: String!) {
  issueCreate(input: {
    teamId: $teamId,
    projectId: $projectId,
    title: $title,
    description: $description
  }) {
    success
    issue {
      id
      identifier
      title
      url
    }
  }
}
"""

issue_desc = """## 목표
로컬에서 개발된 국회 법안 AI 브리프 대시보드(open-parliament)를 GitHub 레포지토리에 연동하고, Streamlit Community Cloud에 무료 배포하여 공개 웹 URL을 확보한다.

## 세부 작업
1. 배포 전 환경 및 보안 점검 (requirements.txt 생성, .env 제외 확인)
2. GitHub 레포지토리 연동 및 push
3. Streamlit Community Cloud (share.streamlit.io) 배포 및 Secrets(API Keys) 환경변수 설정
4. 배포 URL 접속 및 최신 법안 수집/요약 정상 동작 검증
"""

vars_issue = {
    'teamId': team_id,
    'projectId': project_id,
    'title': '[DEPLOY-01] Streamlit Community Cloud 무료 배포 및 공유 URL 구축',
    'description': issue_desc
}

req_issue = urllib.request.Request(
    'https://api.linear.app/graphql',
    data=json.dumps({'query': mutation_issue, 'variables': vars_issue}).encode('utf-8'),
    headers={'Authorization': token, 'Content-Type': 'application/json'}
)

with urllib.request.urlopen(req_issue) as res:
    res_issue_data = json.loads(res.read().decode('utf-8'))
    print('Issue:', json.dumps(res_issue_data, indent=2, ensure_ascii=False))
