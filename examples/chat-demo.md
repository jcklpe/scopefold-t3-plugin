# Bracket Guides demo
Paste either fenced block, including the backticks, into a T3 chat. Hover across the indent bands on the same line, then fold one of the nested branches.

```enzo
Package: <[
    weight: Number,
    trays: [
        [
            [
                [
                    [10, 20],
                    ["Spare"],
                ],
            ],
        ],
        [
            [
                [
                    [30, 40],
                    ["Reserve"],
                ],
            ],
        ],
    ],
]>;

queue: (
    param $action: Function;
    return(@action);
);
queue(@(print("Packed")));
$package.weight;
```

```json
{
  "package": {
    "warehouse": "North",
    "trays": [
      {
        "label": "Primary",
        "slots": [
          {
            "items": [
              [10, 20],
              ["Spare"]
            ],
            "note": "Keep [brackets] inside strings"
          }
        ]
      },
      {
        "label": "Reserve",
        "slots": [
          {
            "items": [
              [30, 40],
              ["Reserve"]
            ]
          }
        ]
      }
    ]
  }
}
```
