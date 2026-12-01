# 단국대 푸드코트 앱 실행 방법

Windows PowerShell과 VS Code 기준입니다. 아래 명령을 순서대로 실행합니다.

1. Python·Git·VS Code가 없다면 PowerShell에서 설치합니다. 이미 설치된 항목은 건너뜁니다.

```powershell
winget install --exact --id Python.Python.3.12
winget install --exact --id Git.Git
winget install --exact --id Microsoft.VisualStudioCode
```

설치 후 PowerShell 또는 VS Code를 완전히 닫았다가 다시 엽니다.
`winget`을 찾을 수 없다면 Microsoft Store에서 **앱 설치 관리자(App Installer)**를 설치한 뒤 다시 실행합니다.

2. 프로젝트를 둘 상위 폴더에서 저장소를 clone하고 VS Code로 엽니다.

```powershell
git clone https://github.com/taegyeong111/dankook-cafeteria.git
cd dankook-cafeteria
code .
```

3. VS Code에서 **터미널 → 새 터미널**을 열고 아래 명령을 실행합니다. 터미널은 프로젝트 폴더에 있어야 합니다.

```powershell
code --install-extension ms-python.python
code --install-extension ms-toolsai.jupyter

py -3.12 --version
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m pip check

code app.ipynb
```

가상환경의 Python을 직접 호출하므로 가상환경 활성화나 PowerShell 실행 정책 변경은 필요하지 않습니다.
`requirements.txt`는 Python 패키지를 설치하는 파일입니다. Python 자체는 1번에서 설치합니다.

4. `app.ipynb` 오른쪽 위 **커널 선택(Select Kernel) → Python 환경 → .venv**를 선택합니다.
목록에 없다면 `Ctrl+Shift+P` → **Python: Select Interpreter**에서 프로젝트의 `.venv\Scripts\python.exe`를 지정하고 커널을 다시 선택합니다.
작업 영역 신뢰를 물으면 본인 저장소인지 확인한 뒤 신뢰합니다.

5. **모두 실행(Run All)**을 누르고 마지막 셀의 입력창에 번호를 입력합니다.

- 주문 시 QR 시연 코드: `123456`
- 시연 순서: `2 메뉴 담기 → 3 주문 → 4 내 주문 → Y → Enter → 수령할 주문번호`
- 종료: 메인에서 `0`
- 일반 식사: 시연 시각 10:30~18:00
- 아침밥: 08:00~09:30

처음 실행하면 DB와 학생 세션 파일은 자동 생성됩니다. 메뉴 TXT와 `data/simulation_orders.csv`는 clone한 폴더 안에 그대로 둡니다.
코드를 수정한 뒤에는 실행 중인 앱을 `0`으로 종료하고 셀을 위에서부터 다시 실행합니다.

다음 실행부터는 프로젝트 폴더를 열고 `.venv` 커널을 선택해 모두 실행하면 됩니다. 패키지를 매번 설치할 필요는 없습니다.

설치 참고: [Python·VS Code 설치](https://learn.microsoft.com/en-us/windows/dev-environment/python), [VS Code 노트북 실행](https://code.visualstudio.com/docs/datascience/jupyter-notebooks).

PC에서 휴대폰 화면으로 웹 시연하기:

위의 가상환경·패키지 설치를 완료한 다음 프로젝트 폴더에서 실행합니다.

```powershell
.\.venv\Scripts\python.exe demo_server.py --open
```

또는 `웹시연_실행.bat`를 더블 클릭합니다. 브라우저가 자동으로 열리며 주소는 `http://127.0.0.1:8765`입니다.
서버 종료는 실행 터미널에서 `Ctrl+C`를 누릅니다.
이미 실행 중인 상태에서 BAT를 다시 누르면 `이미 실행 중입니다`라는 안내와 함께 기존 시연 화면을 엽니다. 안내 창은 아무 키나 눌러 닫습니다.

- PC 가운데 휴대폰 화면에서 매장 조회·QR 인증·여러 매장 담기·수량 수정·주문·준비 완료·수령을 눌러볼 수 있습니다.
- 메뉴 하나가 다 팔리면 해당 메뉴만 `품절`로 표시하고 다른 메뉴는 계속 주문할 수 있습니다. 주메뉴가 모두 소진된 경우는 `주메뉴 품절`, 운영 시간이 끝난 경우는 `영업 종료`로 구분합니다.
- QR 인증번호는 `123456`입니다. 카메라로 스캔하는 기능은 연결하지 않았습니다.
- 내 주문의 `준비 완료 시연`에서 Y를 누르면 픽업 안내가 나오며 수령 완료까지 진행할 수 있습니다.
- PC 왼쪽에서 아침 08:00·마감 09:30·점심 12:00·마감 18:00을 바꿉니다. 주문이나 장바구니가 있다면 먼저 `시연 초기화`를 누릅니다.
- `app.ipynb`의 메뉴·DB 준비·회귀 학습·예측 코드를 재사용합니다. 노트북 입력 반복문은 실행하지 않습니다.
- 웹 주문·재고 DB는 `data/web_demo/cafeteria_simple.db`, 학생 세션·시연 시각은 `data/web_demo/demo_state.json`에 저장합니다. `시연 초기화`는 이 웹 전용 데이터만 초기화합니다.
- 프론트엔드 파일은 `web_demo/`, 연결 서버는 `demo_server.py`입니다. 제출용 노트북과 원래 DB는 그대로 유지합니다.

기능 범위와 노트북·웹 시연의 차이는 [프로젝트 기획서](단국대_푸드코트_프로젝트_기획서.md)에 정리했습니다.
