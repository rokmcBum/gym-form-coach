# 자세 코치 프로토타입

카메라로 웨이트 운동의 횟수를 세고 자세를 음성으로 알려주는 웹 프로토타입.
https://rokmcbum.github.io/gym-form-coach/

## 파일

- `index.html` 화면, 카메라, 음성. 종목별 화면 설정은 `EX`.
- `squat.js` 스쿼트 판정 (템포 포함), `deadlift.js` 데드리프트 판정
- `cycle.js` 나머지 종목. 종목 추가는 `CYCLES` 에 항목 하나.
- `replay.mjs` 저장한 좌표 기록을 다시 판정해 정답과 비교
- `test*.mjs` 합성 데이터 테스트 (`node test.mjs` 등)

고친 뒤에는 `index.html` 의 `VERSION` 과 import 의 `?v=` 숫자를 올린다. 안 올리면 폰에 옛 파일이 10분쯤 남는다.

## 기준값 맞추는 흐름

1. 폰에서 세트를 한다.
2. 결과 화면에서 틀린 회차의 "정답"을 고치고 실제 횟수를 맞춘 뒤 "기록 저장".
3. 받은 `gfc-종목-날짜.json` 을 `recordings/` 에 넣는다. (이 폴더는 저장소에 올라가지 않는다)
4. 재생해서 본다.

```
node replay.mjs recordings/*.json                       # 파일별 결과와 합계
node replay.mjs recordings/*.json --ex squat            # 한 종목만
node replay.mjs --params squat                          # 바꿀 수 있는 기준값
node replay.mjs recordings/*.json --ex squat --sweep depthThigh=0:20:2   # 어느 값이 제일 잘 맞나
node replay.mjs recordings/*.json --set depthThigh=12   # 그 값으로 다시 확인
node replay.mjs recordings/*.json --strict              # 고친 뒤: 횟수가 정답과 다르면 실패
```

5. 좋은 값을 찾으면 `squat.js` 의 `CFG`, `deadlift.js` 의 `DL_CFG`, `cycle.js` 의 `CYCLES` 를 고친다.

기록 파일에는 영상이 아니라 관절 좌표(17개 점)만 들어 있다. 1분에 0.6MB 정도.
