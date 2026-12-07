# DanTable 실행 방법

Git·VS Code가 설치된 Windows PC 기준입니다. PowerShell에서 아래 순서대로 실행합니다.

## 1. 프로젝트 clone

```powershell
git clone https://github.com/taegyeong111/Dantable.git
cd Dantable
code .
```

## 2. 최초 설치

VS Code의 **터미널 → 새 터미널**에서 실행합니다. 터미널 위치는 `requirements.txt`가 있는 프로젝트 폴더입니다. 각 명령이 끝난 뒤 다음 줄을 실행합니다.

```powershell
code --install-extension ms-python.python
code --install-extension ms-toolsai.jupyter

winget install --exact --id Python.Python.3.12 --scope user --source winget

& "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check
```

설치는 처음 한 번만 진행합니다. 이후에는 아래에서 실행할 방식을 선택합니다.

## 3. app.ipynb 실행

```powershell
code app.ipynb
```

오른쪽 위 **커널 선택 → Python 환경 → .venv**를 선택하고 **모두 실행**을 누릅니다. 종료는 마지막 셀의 메인 메뉴에서 `0`입니다.

## 4. 웹 시연 실행

```powershell
.\.venv\Scripts\python.exe demo_server.py --open
```

브라우저에서 휴대폰 형태의 시연 화면이 열립니다. 주소는 `http://127.0.0.1:8765`이며, 종료는 터미널에서 `Ctrl+C`입니다.
설치가 끝난 다음부터는 `웹시연_실행.bat`를 더블 클릭해도 됩니다.

노트북과 웹 시연의 QR 인증번호는 `123456`입니다.
